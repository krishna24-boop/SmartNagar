import express, { Request, Response, NextFunction } from 'express';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import {
  findComplaintById,
  findNearbyComplaints,
  findUserByCredentials,
  findUserByEmail,
  findUserById,
  getComplaintAnalytics,
  initializeDatabase,
  listComplaints,
  listUsers,
  saveComplaint,
  saveComplaintUpdate,
  saveUser,
} from './db';
import {
  classifyComplaint,
  detectSeverity,
  departmentTypeForCategory,
  generateHindiComplaint,
  priorityLevelForSeverity,
  type ComplaintCategory,
  type SeverityLevel,
} from './src/lib/complaintEngine';
import {
  areNearby,
  calculatePriority,
  descriptionsAreSimilar,
  hasPublicSafetyImpact,
  makeWeatherData,
} from './src/lib/priorityEngine';
import type {
  CivicImageCategory,
  ImagePredictionStatus,
  LocalImagePrediction,
  PriorityLevel,
  WeatherRisk,
} from './src/types';

dotenv.config({ path: ['.env.local', '.env'] });

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_CLASSIFIER_OUTPUT_BYTES = 64 * 1024;
const IMAGE_CLASSIFIER_TIMEOUT_MS = 85_000;
let imageClassifierWorker: ChildProcessWithoutNullStreams | null = null;
let imageClassifierStdout = '';
let imageClassifierPending: ((output: string) => void) | null = null;
let imageClassifierQueue: Promise<void> = Promise.resolve();

const imageCategoryToComplaintCategory: Record<CivicImageCategory, ComplaintCategory> = {
  pothole: 'road_pothole',
  garbage: 'garbage_sanitation',
  drainage: 'drainage_waterlogging',
  streetlight_electrical: 'electricity_streetlights',
};

function isCivicImageCategory(value: unknown): value is CivicImageCategory {
  return value === 'pothole' ||
    value === 'garbage' ||
    value === 'drainage' ||
    value === 'streetlight_electrical';
}

function isImagePredictionStatus(value: unknown): value is ImagePredictionStatus {
  return value === 'predicted' ||
    value === 'low_confidence' ||
    value === 'unavailable' ||
    value === 'invalid_image';
}

function unavailableImagePrediction(reasonCode: string): LocalImagePrediction {
  return {
    status: 'unavailable',
    category: null,
    candidateCategory: null,
    departmentType: null,
    confidence: 0,
    threshold: 0.65,
    modelAvailable: false,
    reasonCode,
  };
}

function parseImagePrediction(output: string): LocalImagePrediction {
  const parsed: unknown = JSON.parse(output);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Python classifier returned a non-object response.');
  }

  const response = parsed as Record<string, unknown>;
  if (
    !isImagePredictionStatus(response.status) ||
    (response.category !== null && !isCivicImageCategory(response.category)) ||
    (response.candidateCategory !== null && !isCivicImageCategory(response.candidateCategory)) ||
    typeof response.confidence !== 'number' ||
    !Number.isFinite(response.confidence) ||
    response.confidence < 0 ||
    response.confidence > 1 ||
    typeof response.threshold !== 'number' ||
    !Number.isFinite(response.threshold) ||
    response.threshold < 0 ||
    response.threshold > 1 ||
    typeof response.modelAvailable !== 'boolean'
  ) {
    throw new Error('Python classifier returned an invalid response shape.');
  }

  const category = isCivicImageCategory(response.category) ? response.category : null;
  const candidateCategory = isCivicImageCategory(response.candidateCategory)
    ? response.candidateCategory
    : null;
  if (
    (response.status === 'predicted' && !category) ||
    (response.status === 'low_confidence' && !candidateCategory)
  ) {
    throw new Error('Python classifier returned a category-less prediction.');
  }
  return {
    status: response.status,
    category,
    candidateCategory,
    departmentType: category
      ? departmentTypeForCategory(imageCategoryToComplaintCategory[category])
      : null,
    confidence: response.confidence,
    threshold: response.threshold,
    modelAvailable: response.modelAvailable,
    reasonCode: typeof response.reasonCode === 'string' ? response.reasonCode : null,
  };
}

function startLocalImageClassifierWorker(): ChildProcessWithoutNullStreams | null {
  if (imageClassifierWorker && !imageClassifierWorker.killed) return imageClassifierWorker;

  const pythonExecutable =
    process.env.PYTHON_EXECUTABLE || (process.platform === 'win32' ? 'python' : 'python3');
  const predictorPath = path.resolve(serverDirectory, 'ml', 'predict.py');
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(pythonExecutable, [predictorPath, '--serve'], {
      cwd: serverDirectory,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    console.warn('Could not start the local image classifier:', error);
    return null;
  }

  imageClassifierWorker = child;
  imageClassifierStdout = '';

  child.stdout.on('data', (chunk: Buffer) => {
    if (imageClassifierWorker !== child) return;
    imageClassifierStdout += chunk.toString('utf8');
    if (Buffer.byteLength(imageClassifierStdout) > MAX_CLASSIFIER_OUTPUT_BYTES) {
      const pending = imageClassifierPending;
      imageClassifierPending = null;
      imageClassifierWorker = null;
      imageClassifierStdout = '';
      child.kill();
      pending?.(JSON.stringify(unavailableImagePrediction('classifier_output_too_large')));
      return;
    }

    let newlineIndex = imageClassifierStdout.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = imageClassifierStdout.slice(0, newlineIndex).trim();
      imageClassifierStdout = imageClassifierStdout.slice(newlineIndex + 1);
      newlineIndex = imageClassifierStdout.indexOf('\n');
      if (!line) continue;

      try {
        const message = JSON.parse(line) as Record<string, unknown>;
        if (message.workerReady === true) {
          console.info(
            message.modelAvailable === true
              ? 'Local image classifier model is ready.'
              : `Local image classifier model is unavailable: ${String(message.reasonCode || 'unknown')}`
          );
          continue;
        }
      } catch {
        if (!imageClassifierPending) {
          console.error('Unexpected output from local image classifier:', line);
          continue;
        }
      }

      const pending = imageClassifierPending;
      imageClassifierPending = null;
      if (pending) pending(line);
      else console.warn('Local image classifier returned an unexpected response.');
    }
  });
  child.stderr.on('data', (chunk: Buffer) => {
    const message = chunk.toString('utf8').trim();
    if (message) console.error('Local image classifier:', message);
  });
  child.on('error', (error) => {
    console.warn('Could not start the local image classifier:', error.message);
    if (imageClassifierWorker === child) {
      imageClassifierWorker = null;
      imageClassifierStdout = '';
      const pending = imageClassifierPending;
      imageClassifierPending = null;
      pending?.(JSON.stringify(unavailableImagePrediction('python_unavailable')));
    }
  });
  child.on('close', (code) => {
    if (imageClassifierWorker !== child) return;
    imageClassifierWorker = null;
    imageClassifierStdout = '';
    if (code !== 0) {
      console.error('Local image classifier process failed:', `exit code ${code}`);
    }
    const pending = imageClassifierPending;
    imageClassifierPending = null;
    pending?.(JSON.stringify(unavailableImagePrediction('classifier_process_failed')));
  });
  child.stdin.on('error', (error) => {
    if (imageClassifierWorker !== child) return;
    console.warn('Could not send the image to the local classifier:', error.message);
    const pending = imageClassifierPending;
    imageClassifierPending = null;
    pending?.(JSON.stringify(unavailableImagePrediction('classifier_input_failed')));
  });

  return child;
}

function sendImageToClassifier(imageBase64: string): Promise<LocalImagePrediction> {
  const child = startLocalImageClassifierWorker();
  if (!child) return Promise.resolve(unavailableImagePrediction('python_unavailable'));

  return new Promise((resolve) => {
    let settled = false;
    let timeout: NodeJS.Timeout;
    const finish = (output: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (imageClassifierPending === finish) imageClassifierPending = null;
      try {
        resolve(parseImagePrediction(output));
      } catch (error) {
        console.error('Invalid local image classifier response:', error);
        resolve(unavailableImagePrediction('classifier_response_invalid'));
      }
    };

    imageClassifierPending = finish;
    timeout = setTimeout(() => {
      finish(JSON.stringify(unavailableImagePrediction('classifier_timeout')));
      if (imageClassifierWorker === child) {
        imageClassifierWorker = null;
        imageClassifierStdout = '';
      }
      child.kill();
    }, IMAGE_CLASSIFIER_TIMEOUT_MS);

    child.stdin.write(`${JSON.stringify({ imageBase64 })}\n`, 'utf8', (error) => {
      if (!error) return;
      child.kill();
      finish(JSON.stringify(unavailableImagePrediction('classifier_input_failed')));
    });
  });
}

function runLocalImagePrediction(imageBase64: string): Promise<LocalImagePrediction> {
  const prediction = imageClassifierQueue.then(() => sendImageToClassifier(imageBase64));
  imageClassifierQueue = prediction.then(() => undefined, () => undefined);
  return prediction;
}

function isDepartmentType(value: unknown): value is DbComplaint['category'] {
  return value === 'sadak' || value === 'safai' || value === 'bijli' || value === 'jal';
}

function isSeverityLevel(value: unknown): value is SeverityLevel {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'critical';
}

function isWeatherRisk(value: unknown): value is WeatherRisk {
  return value === 'normal' ||
    value === 'light_rain' ||
    value === 'heavy_rain' ||
    value === 'flood';
}

function isPriorityLevel(value: unknown): value is PriorityLevel {
  return value === 'kam' || value === 'madhyam' || value === 'gambhir' || value === 'turant';
}

function priorityLevelFromAnalysis(value: unknown): PriorityLevel {
  if (isPriorityLevel(value)) return value;
  if (value === 'low') return 'kam';
  if (value === 'medium') return 'madhyam';
  if (value === 'high') return 'gambhir';
  if (value === 'critical') return 'turant';
  return 'madhyam';
}

app.use(express.json({ limit: '6mb' }));

// API boundary types for records stored in SQLite.
export interface DbUser {
  id: string;
  name: string;
  emailOrMobile: string;
  passwordHash: string;
  role: 'nagrik' | 'department' | 'nagar_nigam' | 'admin';
  department?: 'sadak' | 'safai' | 'bijli' | 'jal';
  createdAt: string;
}

export interface DbComplaint {
  id: string;
  trackingId: string;
  citizenId: string;
  citizenName: string;
  citizenContact: string;
  title: string;
  description: string;
  hindiDraft: string;
  category: 'sadak' | 'safai' | 'bijli' | 'jal';
  photoUrl: string;
  location: {
    lat: number;
    lng: number;
    address: string;
    landmark?: string;
    ward?: string;
  };
  aiAnalysis: {
    problemIdentified: string;
    detectedSeverity: 'kam' | 'madhyam' | 'gambhir' | 'turant';
    detectedCategory: 'sadak' | 'safai' | 'bijli' | 'jal';
    severityReason: string;
    aiEstimatedDays: number;
    aiEtaText: string;
  };
  priority: {
    severityPoints: number;
    weatherPoints: number;
    duplicatePoints: number;
    pendingDaysPoints: number;
    publicSafetyPoints: number;
    totalScore: number;
    level: 'kam' | 'madhyam' | 'gambhir' | 'turant';
    reason: string;
  };
  weather: {
    risk: WeatherRisk;
    source: 'manual' | 'simulated';
    label: string;
  };
  departmentEta?: string;
  departmentAssignedTo?: string;
  departmentNote?: string;
  status: 'darj' | 'kaam_chalu' | 'ho_gaya';
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  resolutionPhotoUrl?: string;
  resolutionNote?: string;
  isLate: boolean;
  slaHours: number;
  hoursElapsed: number;
  isSampleData?: boolean;
}

// Seed Users
function requiredSeedPassword(variableName: string): string {
  const password = process.env[variableName];
  if (!password) {
    throw new Error(`${variableName} must be set in the environment to initialize demo accounts.`);
  }
  return password;
}

const seedUsers: DbUser[] = [
  {
    id: 'user-nagrik-1',
    name: 'रमेश कुमार (नागरिक)',
    emailOrMobile: 'ramesh',
    passwordHash: requiredSeedPassword('DEMO_CITIZEN_PASSWORD'),
    role: 'nagrik',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-dept-sadak',
    name: 'सड़क विभाग',
    emailOrMobile: 'sadak',
    passwordHash: requiredSeedPassword('DEMO_ROADS_PASSWORD'),
    role: 'department',
    department: 'sadak',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-dept-safai',
    name: 'सफाई विभाग',
    emailOrMobile: 'safai',
    passwordHash: requiredSeedPassword('DEMO_SANITATION_PASSWORD'),
    role: 'department',
    department: 'safai',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-dept-bijli',
    name: 'बिजली विभाग',
    emailOrMobile: 'bijli',
    passwordHash: requiredSeedPassword('DEMO_ELECTRICITY_PASSWORD'),
    role: 'department',
    department: 'bijli',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-dept-jal',
    name: 'जल विभाग',
    emailOrMobile: 'jal',
    passwordHash: requiredSeedPassword('DEMO_WATER_PASSWORD'),
    role: 'department',
    department: 'jal',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-nigam-hq',
    name: 'नगर निगम HQ',
    emailOrMobile: 'nigam',
    passwordHash: requiredSeedPassword('DEMO_NIGAM_PASSWORD'),
    role: 'nagar_nigam',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'user-admin',
    name: 'मुख्य व्यवस्थापक',
    emailOrMobile: 'admin',
    passwordHash: requiredSeedPassword('DEMO_ADMIN_PASSWORD'),
    role: 'admin',
    createdAt: new Date().toISOString(),
  },
];

// Base Coordinates: Central City Hub (e.g. Lucknow / Hazratganj zone 26.8467, 80.9462)
const seedComplaints: DbComplaint[] = [
  {
    id: 'comp-seed-1',
    trackingId: 'NN-2026-8812',
    citizenId: 'user-nagrik-1',
    citizenName: 'रमेश कुमार',
    citizenContact: '+91 98765 43210 (ramesh@example.com)',
    title: 'मुख्य मार्ग पर गहरा गड्ढा - 2 दोपहिया वाहन गिर चुके हैं',
    description: 'हजरतगंज चौराहे के पास बीच सड़क पर करीब 2 फीट चौड़ा और 8 इंच गहरा गड्ढा है। बारिश में पानी भरने पर दिखाई नहीं देता।',
    hindiDraft: 'सेवा में, अधिशासी अभियंता (सड़क एवं PWD), नगर निगम। विषय: हजरतगंज चौराहे के निकट जानलेवा गड्ढे की तत्काल मरम्मत बाबत। महोदय, मुख्य सड़क पर अत्यंत गहरा गड्ढा होने से दुर्घटना का भारी अंदेशा है। कृपया तुरंत डामरीकरण करवाएं।',
    category: 'sadak',
    photoUrl: 'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?auto=format&fit=crop&w=600&q=80',
    location: {
      lat: 26.8524,
      lng: 80.9412,
      address: 'हजरतगंज मेन रोड, पिलर सं. 44 के सामने, वार्ड 12',
      landmark: 'हनुमान मंदिर के पास',
      ward: 'वार्ड 12 - हजरतगंज',
    },
    aiAnalysis: {
      problemIdentified: 'गहरा सड़क गड्ढा (Severe Asphalt Pothole)',
      detectedSeverity: 'turant',
      detectedCategory: 'sadak',
      severityReason: 'मुख्य यातायात मार्ग पर गहरा गड्ढा है। इस नमूना रिकॉर्ड में भारी वर्षा जोखिम सिम्युलेटेड है।',
      aiEstimatedDays: 2,
      aiEtaText: 'स्थानीय नियमों का अनुमान: 2 दिन (विभागीय पुष्टि आवश्यक)',
    },
    priority: {
      severityPoints: 65,
      weatherPoints: 25,
      duplicatePoints: 10,
      pendingDaysPoints: 15,
      publicSafetyPoints: 20,
      totalScore: 115,
      level: 'turant',
      reason: 'गंभीर गड्ढा (65) + भारी बारिश चेतावनी (25) + क्लस्टर 2 शिकायतें (10) + 3 दिन लंबित (15)',
    },
    weather: {
      risk: 'heavy_rain',
      source: 'simulated',
      label: 'भारी वर्षा जोखिम',
    },
    departmentEta: '2 दिन में (कार्य दल रवाना)',
    departmentAssignedTo: 'कनिष्ठ अभियंता वर्मा, टीम-B',
    departmentNote: 'गिट्टी और बिटुमिन मिक्सर ट्रक आवंटित कर दिया गया है।',
    status: 'kaam_chalu',
    createdAt: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    isLate: true,
    slaHours: 48,
    hoursElapsed: 72,
    isSampleData: true,
  },
  {
    id: 'comp-seed-2',
    trackingId: 'NN-2026-8815',
    citizenId: 'user-nagrik-2',
    citizenName: 'सुनीता शर्मा',
    citizenContact: '+91 94150 11223 (sunita.sharma@domain.in)',
    title: 'आवासीय क्षेत्र में खुला नाला और कचरे का भराव',
    description: 'वार्ड 18 गोमती नगर में खुला नाला ओवरफ्लो हो रहा है, बदबू फैल रही है और संक्रामक बीमारियों का खतरा है।',
    hindiDraft: 'सेवा में, नगर स्वास्थ्य अधिकारी / जल निकासी विभाग, नगर निगम। विषय: गोमती नगर ब्लॉक C में नाले की तत्काल गाद सफाई व जल निकासी बाबत। महोदय, नाला चोक होने से गंदा पानी सड़क पर आ रहा है। कृपया जेटिंग मशीन से सफाई करवाएं।',
    category: 'jal',
    photoUrl: 'https://images.unsplash.com/photo-1618477388954-7852f32655ec?auto=format&fit=crop&w=600&q=80',
    location: {
      lat: 26.8580,
      lng: 80.9980,
      address: 'गोमती नगर, पत्रकार पुरम मार्केट के पीछे, वार्ड 18',
      landmark: 'पार्क गेट नंबर 2',
      ward: 'वार्ड 18 - गोमती नगर',
    },
    aiAnalysis: {
      problemIdentified: 'खुला चोक नाला व जलभराव (Blocked Drainage Overflow)',
      detectedSeverity: 'gambhir',
      detectedCategory: 'jal',
      severityReason: 'सिम्युलेटेड भारी वर्षा जोखिम में गंदा पानी घरों में घुसने की आशंका बढ़ सकती है।',
      aiEstimatedDays: 2,
      aiEtaText: 'स्थानीय नियमों का अनुमान: 2 दिन (विभागीय पुष्टि आवश्यक)',
    },
    priority: {
      severityPoints: 45,
      weatherPoints: 25,
      duplicatePoints: 20,
      pendingDaysPoints: 10,
      publicSafetyPoints: 0,
      totalScore: 100,
      level: 'turant',
      reason: 'जलभराव जोखिम (45) + बारिश अलर्ट (25) + 3 डुप्लीकेट रिपोर्ट (20) + लंबित (10)',
    },
    weather: {
      risk: 'heavy_rain',
      source: 'simulated',
      label: 'भारी वर्षा जोखिम',
    },
    status: 'darj',
    createdAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
    isLate: true,
    slaHours: 36,
    hoursElapsed: 48,
    isSampleData: true,
  },
  {
    id: 'comp-seed-3',
    trackingId: 'NN-2026-8820',
    citizenId: 'user-nagrik-3',
    citizenName: 'अब्दुल कलाम',
    citizenContact: '+91 91234 56789',
    title: 'स्ट्रीट लाइट खंभे से खुला लटकता तार - करंट का खतरा',
    description: 'चारबाग स्टेशन रोड पर बिजली पोल संख्या 19 से नंगा तार जमीन से 4 फीट ऊपर झूल रहा है। बच्चों और राहगीरों के लिए जानलेवा है।',
    hindiDraft: 'सेवा में, सहायक अधिशासी अभियंता (मार्ग प्रकाश/विद्युत विभाग)। विषय: चारबाग रोड पर विद्युत पोल से लटकते नंगे तार की तत्काल मरम्मत बाबत। महोदय, किसी भी समय भीषण करंट की दुर्घटना हो सकती है। अविलंब लाइनमैन भेजें।',
    category: 'bijli',
    photoUrl: 'https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=600&q=80',
    location: {
      lat: 26.8320,
      lng: 80.9190,
      address: 'चारबाग रेलवे स्टेशन मार्ग, पोल संख्या 19',
      landmark: 'बस स्टैंड के पास',
      ward: 'वार्ड 07 - चारबाग',
    },
    aiAnalysis: {
      problemIdentified: 'खुला विद्युत तार (Hanging Live Electric Wire)',
      detectedSeverity: 'turant',
      detectedCategory: 'bijli',
      severityReason: 'जमीन के बेहद करीब नंगा तार होने से घातक विद्युत आघात (Electrocution) का तत्काल खतरा।',
      aiEstimatedDays: 1,
      aiEtaText: 'स्थानीय नियमों का अनुमान: 24 घंटे (विभागीय पुष्टि आवश्यक)',
    },
    priority: {
      severityPoints: 65,
      weatherPoints: 20,
      duplicatePoints: 0,
      pendingDaysPoints: 5,
      publicSafetyPoints: 20,
      totalScore: 90,
      level: 'turant',
      reason: 'अति-गंभीर सुरक्षा खतरा (65) + सीलन/बारिश में करंट रिस्क (20) + 1 दिन (5)',
    },
    weather: {
      risk: 'heavy_rain',
      source: 'simulated',
      label: 'भारी वर्षा जोखिम',
    },
    departmentEta: 'आज शाम 6 बजे तक',
    departmentAssignedTo: 'इलेक्ट्रिशियन टीम-4',
    departmentNote: 'शटडाउन लेकर केबल इन्सुलेशन और बॉक्स रिप्लेसमेंट कार्य प्रगति पर है।',
    status: 'kaam_chalu',
    createdAt: new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    isLate: false,
    slaHours: 24,
    hoursElapsed: 22,
    isSampleData: true,
  },
  {
    id: 'comp-seed-4',
    trackingId: 'NN-2026-8824',
    citizenId: 'user-nagrik-4',
    citizenName: 'प्रियंका राय',
    citizenContact: '+91 97890 12345',
    title: 'सार्वजनिक डस्टबिन ओवरफ्लो एवं सड़क पर कूड़े का ढेर',
    description: 'आलमबाग कम्युनिटी सेंटर के पास 4 दिनों से कचरा गाड़ी नहीं आई है। कूड़ा सड़क पर बिखर गया है और आवारा पशु जमा हो रहे हैं।',
    hindiDraft: 'सेवा में, क्षेत्रीय सफाई निरीक्षक (स्वच्छता विंग), नगर निगम। विषय: आलमबाग में डंपर कचरा उठाने बाबत। महोदय, दुर्गंध और संक्रामक रोग का खतरा बढ़ रहा है। कृपया आज ही कचरा उठवाकर कीटनाशक छिड़काव कराएं।',
    category: 'safai',
    photoUrl: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
    location: {
      lat: 26.8190,
      lng: 80.9020,
      address: 'आलमबाग मार्केट, कम्युनिटी सेंटर के सामने',
      landmark: 'बैंक ऑफ बड़ौदा के पास',
      ward: 'वार्ड 23 - आलमबाग',
    },
    aiAnalysis: {
      problemIdentified: 'अनियंत्रित कचरा ढेर (Overflowing Waste Dump)',
      detectedSeverity: 'madhyam',
      detectedCategory: 'safai',
      severityReason: 'सफाई न होने से सार्वजनिक स्वास्थ्य व मक्खियों का प्रकोप। बारिश में कचरा बहकर नालियों में जा सकता है।',
      aiEstimatedDays: 1,
      aiEtaText: 'स्थानीय नियमों का अनुमान: 1 दिन (विभागीय पुष्टि आवश्यक)',
    },
    priority: {
      severityPoints: 25,
      weatherPoints: 15,
      duplicatePoints: 10,
      pendingDaysPoints: 20,
      publicSafetyPoints: 0,
      totalScore: 70,
      level: 'gambhir',
      reason: 'मध्यम स्वच्छता समस्या (25) + बारिश जोखिम (15) + क्लस्टर (10) + 4 दिन पुराना (20)',
    },
    weather: {
      risk: 'light_rain',
      source: 'simulated',
      label: 'हल्की वर्षा',
    },
    status: 'darj',
    createdAt: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString(),
    isLate: true,
    slaHours: 24,
    hoursElapsed: 96,
    isSampleData: true,
  },
  {
    id: 'comp-seed-5',
    trackingId: 'NN-2026-8801',
    citizenId: 'user-nagrik-1',
    citizenName: 'रमेश कुमार',
    citizenContact: '+91 98765 43210 (ramesh@example.com)',
    title: 'पेयजल पाइपलाइन लीकेज - साफ पानी व्यर्थ बह रहा था',
    description: 'वार्ड 12 मेन रोड पर पेयजल आपूर्ति की मुख्य पाइप में लीकेज था। पानी सड़क पर जमा हो रहा था।',
    hindiDraft: 'सेवा में, जलकल अभियंता, नगर निगम। पेयजल लीकेज दुरुस्त करने बाबत।',
    category: 'jal',
    photoUrl: 'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80',
    location: {
      lat: 26.8480,
      lng: 80.9490,
      address: 'अशोक मार्ग, सिविल लाइंस, वार्ड 12',
      landmark: 'पोस्ट ऑफिस के सामने',
      ward: 'वार्ड 12 - सिविल लाइंस',
    },
    aiAnalysis: {
      problemIdentified: 'जल आपूर्ति पाइपलाइन लीकेज (Clean Water Pipe Leak)',
      detectedSeverity: 'madhyam',
      detectedCategory: 'jal',
      severityReason: 'शुद्ध पेयजल की बर्बादी एवं सड़क पर दबाव।',
      aiEstimatedDays: 1,
      aiEtaText: 'स्थानीय नियमों का अनुमान: 1 दिन (विभागीय पुष्टि आवश्यक)',
    },
    priority: {
      severityPoints: 25,
      weatherPoints: 0,
      duplicatePoints: 0,
      pendingDaysPoints: 5,
      publicSafetyPoints: 0,
      totalScore: 30,
      level: 'kam',
      reason: 'सामान्य लीकेज (25) + सामान्य मौसम (0) + 1 दिन (5)',
    },
    weather: {
      risk: 'normal',
      source: 'simulated',
      label: 'सामान्य मौसम',
    },
    departmentEta: '1 दिन में पूर्ण किया गया',
    departmentAssignedTo: 'प्लम्बर यूनिट 2',
    departmentNote: 'पाइप क्लैंपिंग एवं सीमेंट सीलिंग कार्य संपन्न। पानी की आपूर्ति बहाल।',
    status: 'ho_gaya',
    createdAt: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString(),
    resolvedAt: new Date(Date.now() - 1 * 24 * 3600 * 1000).toISOString(),
    resolutionPhotoUrl: 'https://images.unsplash.com/photo-1542013936693-884638332954?auto=format&fit=crop&w=600&q=80',
    resolutionNote: 'सड़क की सतह को ठीक करके नया सीमेंट वाल्व बॉक्स लगा दिया गया है। नागरिक संतुष्टि दर्ज।',
    isLate: false,
    slaHours: 48,
    hoursElapsed: 36,
    isSampleData: true,
  },
];

// Authentication Middleware Simulator
const diagnosisSessions = new Map<string, { userId: string; expiresAt: number }>();
const diagnosisRateLimits = new Map<string, { count: number; resetAt: number }>();
const DIAGNOSIS_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const DIAGNOSIS_RATE_LIMIT = 10;
const DIAGNOSIS_RATE_WINDOW_MS = 15 * 60 * 1000;

function createDiagnosisSession(user: DbUser): string {
  const token = randomBytes(32).toString('hex');
  diagnosisSessions.set(token, {
    userId: user.id,
    expiresAt: Date.now() + DIAGNOSIS_SESSION_TTL_MS,
  });
  return token;
}

function getDiagnosisUser(req: Request): DbUser | null {
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || '');
  if (!match) return null;

  const session = diagnosisSessions.get(match[1]);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    diagnosisSessions.delete(match[1]);
    return null;
  }

  return findUserById<DbUser>(session.userId);
}

function isLocalDevelopmentRequest(req: Request): boolean {
  const address = req.socket.remoteAddress;
  return process.env.NODE_ENV !== 'production' &&
    (address === '::1' || address === '127.0.0.1' || address === '::ffff:127.0.0.1');
}

function checkDiagnosisRateLimit(userId: string, ipAddress: string): number {
  const now = Date.now();
  for (const [key, entry] of diagnosisRateLimits) {
    if (entry.resetAt <= now) diagnosisRateLimits.delete(key);
  }

  const keys = [`account:${userId}`, `ip:${ipAddress}`];
  const limitedEntry = keys
    .map((key) => diagnosisRateLimits.get(key))
    .find((entry) => entry && entry.count >= DIAGNOSIS_RATE_LIMIT);
  if (limitedEntry) {
    return Math.ceil((limitedEntry.resetAt - now) / 1000);
  }

  for (const key of keys) {
    const entry = diagnosisRateLimits.get(key);
    if (entry && entry.resetAt > now) {
      entry.count += 1;
    } else {
      diagnosisRateLimits.set(key, { count: 1, resetAt: now + DIAGNOSIS_RATE_WINDOW_MS });
    }
  }
  return 0;
}

function getUserFromToken(req: Request): DbUser | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const token = authHeader.replace('Bearer ', '');
  return findUserById<DbUser>(token);
}

// ----------------- API ROUTES -----------------

// 1. Auth: Sign Up (Nagrik)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  const { name, emailOrMobile, password } = req.body;
  if (!name || !emailOrMobile || !password) {
    return res.status(400).json({ error: 'नाम, मोबाइल/ईमेल और पासवर्ड आवश्यक हैं।' });
  }

  const existing = findUserByEmail<DbUser>(emailOrMobile);
  if (existing) {
    return res.status(400).json({ error: 'यह ईमेल/मोबाइल पहले से पंजीकृत है।' });
  }

  const newUser: DbUser = {
    id: `user-nagrik-${randomBytes(12).toString('hex')}`,
    name,
    emailOrMobile,
    passwordHash: password, // In production bcrypt hash; for fast demo demo-password storage
    role: 'nagrik',
    createdAt: new Date().toISOString(),
  };
  saveUser(newUser);

  res.json({
    token: newUser.id,
    diagnosisToken: createDiagnosisSession(newUser),
    user: {
      id: newUser.id,
      name: newUser.name,
      emailOrMobile: newUser.emailOrMobile,
      role: newUser.role,
    },
  });
});

// 2. Auth: Login
app.post('/api/auth/login', (req: Request, res: Response) => {
  const { emailOrMobile, password } = req.body;
  if (!emailOrMobile || !password) {
    return res.status(400).json({ error: 'आईडी और पासवर्ड दर्ज करें।' });
  }

  const user = findUserByCredentials<DbUser>(emailOrMobile, password);

  if (!user) {
    return res.status(401).json({ error: 'अमान्य क्रेडेंशियल! कृपया सही आईडी और पासवर्ड दर्ज करें।' });
  }

  res.json({
    token: user.id,
    diagnosisToken: createDiagnosisSession(user),
    user: {
      id: user.id,
      name: user.name,
      emailOrMobile: user.emailOrMobile,
      role: user.role,
      department: user.department,
    },
  });
});

app.post('/api/auth/diagnosis-session', (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user) {
    return res.status(401).json({ error: 'लॉगिन सत्र समाप्त हो गया है। कृपया दोबारा लॉगिन करें।' });
  }

  res.json({ diagnosisToken: createDiagnosisSession(user) });
});

// Quick Seed Users info endpoint for effortless reviewer login
app.get('/api/auth/demo-accounts', (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'केवल मुख्य व्यवस्थापक यह जानकारी देख सकता है।' });
  }

  res.json({
    accounts: listUsers<DbUser>().map((u) => ({
      id: u.id,
      name: u.name,
      emailOrMobile: u.emailOrMobile,
      passwordHash: u.passwordHash,
      role: u.role,
      department: u.department,
    })),
  });
});

app.get('/api/admin/users', (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'केवल मुख्य व्यवस्थापक उपयोगकर्ता डेटा प्रबंधित कर सकता है।' });
  }

  res.json({
    users: listUsers<DbUser>().map((u) => ({
      id: u.id,
      name: u.name,
      emailOrMobile: u.emailOrMobile,
      password: u.passwordHash,
      role: u.role,
      department: u.department,
      createdAt: u.createdAt,
    })),
  });
});

app.patch('/api/admin/users/:id', async (req: Request, res: Response) => {
  const admin = getUserFromToken(req);
  if (!admin || admin.role !== 'admin') {
    return res.status(403).json({ error: 'केवल मुख्य व्यवस्थापक उपयोगकर्ता अपडेट कर सकता है।' });
  }

  const { id } = req.params;
  const target = findUserById<DbUser>(id);
  if (!target) {
    return res.status(404).json({ error: 'उपयोगकर्ता नहीं मिला।' });
  }

  const { name, emailOrMobile, password, role, department } = req.body || {};

  if (name) target.name = name;
  if (emailOrMobile) target.emailOrMobile = emailOrMobile;
  if (password) target.passwordHash = password;
  if (role) target.role = role;
  if (department !== undefined) {
    target.department = department || undefined;
  }

  if (role === 'department' && !target.department) {
    target.department = 'sadak';
  }

  if (role !== 'department') {
    target.department = undefined;
  }

  saveUser(target);

  res.json({
    message: 'उपयोगकर्ता जानकारी अपडेट हो गई है।',
    user: {
      id: target.id,
      name: target.name,
      emailOrMobile: target.emailOrMobile,
      password: target.passwordHash,
      role: target.role,
      department: target.department,
    },
  });
});

// 3. AI Vision Diagnosis
app.post('/api/ai/diagnose', async (req: Request, res: Response) => {
  try {
    const user = getDiagnosisUser(req);
    const localDevelopmentRequest = isLocalDevelopmentRequest(req);
    if (!user && !localDevelopmentRequest) {
      return res.status(401).json({ error: 'समस्या विश्लेषण के लिए लॉगिन आवश्यक है।' });
    }

    const {
      imageBase64,
      userNotes,
      description,
      category: requestedCategory,
      severityOverride,
      weatherRisk: requestedWeatherRisk,
    } = req.body || {};
    if (typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'वैध फोटो प्रदान करें।' });
    }

    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageBase64);
    if (!match) {
      return res.status(400).json({ error: 'फोटो JPEG, PNG या WebP फ़ॉर्मेट में होनी चाहिए।' });
    }
    if (match[2].length % 4 !== 0) {
      return res.status(400).json({ error: 'फोटो का Base64 डेटा मान्य नहीं है।' });
    }
    if (Buffer.byteLength(match[2], 'base64') > MAX_UPLOAD_BYTES) {
      return res.status(413).json({ error: 'फोटो 4 MB से छोटी होनी चाहिए।' });
    }

    if (!localDevelopmentRequest && user) {
      const retryAfterSeconds = checkDiagnosisRateLimit(
        user.id,
        req.ip || req.socket.remoteAddress || 'unknown'
      );
      if (retryAfterSeconds > 0) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
        return res.status(429).json({ error: 'विश्लेषण की सीमा पूरी हुई। 15 मिनट बाद पुनः प्रयास करें।' });
      }
    }
    const notes = typeof userNotes === 'string'
      ? userNotes.slice(0, 1000)
      : typeof description === 'string'
        ? description.slice(0, 1000)
        : '';
    const textClassification = classifyComplaint(notes);
    const imagePrediction = await runLocalImagePrediction(imageBase64);
    if (imagePrediction.status === 'unavailable') {
      console.warn('Local image classifier unavailable:', imagePrediction.reasonCode || 'unknown');
    }
    const detectedCategory =
      imagePrediction.status === 'predicted' && imagePrediction.category
        ? imageCategoryToComplaintCategory[imagePrediction.category]
        : textClassification.category;
    const complaint = generateHindiComplaint(detectedCategory);
    const selectedCategory =
      departmentTypeForCategory(detectedCategory) ||
      (isDepartmentType(requestedCategory) ? requestedCategory : 'sadak');
    const severityAssessment = detectSeverity(
      notes,
      detectedCategory,
      isSeverityLevel(severityOverride) ? severityOverride : undefined
    );
    const severity = priorityLevelForSeverity(severityAssessment.level);
    const aiEstimatedDays = { low: 5, medium: 3, high: 2, critical: 1 }[severityAssessment.level];
    const safetyRisk = {
      low: 'सामान्य (Low)',
      medium: 'मध्यम (Medium)',
      high: 'उच्च (High)',
      critical: 'अति उच्च (Critical)',
    }[severityAssessment.level];
    const aiResult = {
      problemTitle: complaint.title,
      category: selectedCategory,
      severity,
      severityReason: severityAssessment.reason,
      hindiDraft: complaint.hindiDraft,
      aiEstimatedDays,
      aiEtaText: `स्थानीय नियमों का अनुमान: ${aiEstimatedDays} दिन (विभागीय पुष्टि आवश्यक)`,
      safetyRisk,
      hindiDescription: complaint.hindiDescription,
      departmentName: complaint.departmentName,
      suggestedAction: complaint.suggestedAction,
    };

    const weatherRisk = isWeatherRisk(requestedWeatherRisk) ? requestedWeatherRisk : 'normal';
    const weatherData = makeWeatherData(weatherRisk, 'manual');
    const priority = calculatePriority({
      severity,
      category: selectedCategory,
      weatherRisk,
      duplicateCount: 0,
      pendingHours: 0,
      publicSafetyImpact: hasPublicSafetyImpact(notes),
    });

    res.json({
      aiAnalysis: aiResult,
      aiProvider: 'local',
      classification: {
        ...textClassification,
        departmentType: departmentTypeForCategory(textClassification.category),
      },
      imagePrediction,
      severityAssessment,
      complaint,
      weather: weatherData,
      priority,
    });
  } catch (error) {
    console.error('Local diagnosis error:', error);
    res.status(500).json({ error: 'समस्या विश्लेषण में त्रुटि हुई। कृपया पुनः प्रयास करें।' });
  }
});

// 4. GET Complaints - WITH STRICT PRIVACY CONTROLS!
// "Department aur Nagar Nigam ke API response mein nagrik ka naam, mobile, email hota hi nahi. Ye sirf screen se chhupana nahi hai, server se hi nahi jaata."
app.get('/api/complaints', (req: Request, res: Response) => {
  const user = getUserFromToken(req);

  // If no auth token, reject
  if (!user) {
    return res.status(401).json({ error: 'लॉगिन आवश्यक है।' });
  }

  const filters = user.role === 'nagrik'
    ? { citizenId: user.id }
    : user.role === 'department'
      ? { category: user.department }
      : {};
  const allComplaints = listComplaints<DbComplaint>();
  const filteredComplaints = listComplaints<DbComplaint>(filters);
  const now = Date.now();

  // PRIVACY SANITIZATION:
  // If role is 'department' or 'nagar_nigam', STRIP CITIZEN IDENTITY AT SERVER LEVEL
  const sanitized = filteredComplaints.map((item) => {
    const hoursElapsed = Math.max(0, Math.floor((now - Date.parse(item.createdAt)) / 3_600_000));
    const duplicateCount = item.status === 'ho_gaya'
      ? 0
      : allComplaints.filter((other) =>
          other.id !== item.id &&
          other.status !== 'ho_gaya' &&
          other.category === item.category &&
          areNearby(item.location, other.location) &&
          descriptionsAreSimilar(item.description, other.description)
        ).length;
    const severity = priorityLevelFromAnalysis(item.aiAnalysis.detectedSeverity);
    const priority = calculatePriority({
      severity,
      category: item.category,
      weatherRisk: item.weather?.risk || 'normal',
      duplicateCount,
      pendingHours: item.status === 'ho_gaya' ? 0 : hoursElapsed,
      publicSafetyImpact: hasPublicSafetyImpact(item.description),
    });
    const clone = {
      ...item,
      hoursElapsed,
      isLate: item.status !== 'ho_gaya' && hoursElapsed > item.slaHours,
      priority,
    };
    if (user.role === 'department' || user.role === 'nagar_nigam') {
      const { citizenId: _citizenId, citizenName: _citizenName, citizenContact: _citizenContact, ...publicComplaint } = clone;
      return publicComplaint;
    }
    return clone;
  });

  // Sort by priority totalScore descending
  sanitized.sort((a, b) => b.priority.totalScore - a.priority.totalScore);

  res.json({ complaints: sanitized });
});

// 5. POST Complaint (Citizen creates new complaint)
app.post('/api/complaints', async (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user || user.role !== 'nagrik') {
    return res.status(403).json({ error: 'केवल नागरिक शिकायत दर्ज कर सकते हैं।' });
  }

  const {
    title,
    description,
    hindiDraft,
    category,
    photoUrl,
    location,
    aiAnalysis,
    weatherRisk: requestedWeatherRisk,
  } = req.body;

  if (!title || !category || !photoUrl || !location) {
    return res.status(400).json({ error: 'शिकायत का शीर्षक, विभाग, फोटो एवं स्थान आवश्यक हैं।' });
  }
  if (!isDepartmentType(category)) {
    return res.status(400).json({ error: 'मान्य विभाग चुनें।' });
  }
  if (
    typeof location.lat !== 'number' ||
    !Number.isFinite(location.lat) ||
    location.lat < -90 ||
    location.lat > 90 ||
    typeof location.lng !== 'number' ||
    !Number.isFinite(location.lng) ||
    location.lng < -180 ||
    location.lng > 180
  ) {
    return res.status(400).json({ error: 'शिकायत के लिए मान्य अक्षांश और देशांतर आवश्यक हैं।' });
  }

  if (typeof photoUrl !== 'string') {
    return res.status(400).json({ error: 'वैध फोटो प्रदान करें।' });
  }
  const complaintPhotoMatch = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(photoUrl);
  if (!complaintPhotoMatch || complaintPhotoMatch[2].length % 4 !== 0) {
    return res.status(400).json({ error: 'फोटो JPEG, PNG या WebP फ़ॉर्मेट में होनी चाहिए।' });
  }
  if (Buffer.byteLength(complaintPhotoMatch[2], 'base64') > MAX_UPLOAD_BYTES) {
    return res.status(413).json({ error: 'फोटो 4 MB से छोटी होनी चाहिए।' });
  }

  const complaintDescription = typeof description === 'string' && description.trim()
    ? description.trim()
    : String(title).trim();
  const duplicates = findNearbyComplaints<DbComplaint>(
    category,
    location.lat,
    location.lng,
    500
  ).filter((existing) =>
    areNearby(location, existing.location, 500) &&
    descriptionsAreSimilar(complaintDescription, existing.description)
  );
  const weatherRisk = isWeatherRisk(requestedWeatherRisk) ? requestedWeatherRisk : 'normal';
  const requestedSeverity = aiAnalysis && typeof aiAnalysis === 'object'
    ? aiAnalysis.severity ?? aiAnalysis.detectedSeverity
    : undefined;
  const detectedSeverity = priorityLevelFromAnalysis(requestedSeverity);
  const calculatedPriority = calculatePriority({
    severity: detectedSeverity,
    category,
    weatherRisk,
    duplicateCount: duplicates.length,
    pendingHours: 0,
    publicSafetyImpact: hasPublicSafetyImpact(complaintDescription),
  });
  const finalLevel = calculatedPriority.level;

  const newId = `comp-${randomBytes(12).toString('hex')}`;
  const trackingNumber = `NN-2026-${randomBytes(4).readUInt32BE(0) % 9000 + 1000}`;
  const now = new Date().toISOString();
  const aiAnalysisRecord: DbComplaint['aiAnalysis'] = {
    problemIdentified: aiAnalysis?.problemIdentified || aiAnalysis?.problemTitle || title,
    detectedSeverity,
    detectedCategory: category,
    severityReason: aiAnalysis?.severityReason || 'स्थानीय नियम-आधारित गंभीरता सुझाव।',
    aiEstimatedDays: Number(aiAnalysis?.aiEstimatedDays) || 2,
    aiEtaText: aiAnalysis?.aiEtaText || 'स्थानीय नियमों का अनुमान: 2 दिन (विभागीय पुष्टि आवश्यक)',
  };

  const newComplaint: DbComplaint = {
    id: newId,
    trackingId: trackingNumber,
    citizenId: user.id,
    citizenName: user.name,
    citizenContact: user.emailOrMobile,
    title: String(title).trim(),
    description: complaintDescription,
    hindiDraft: typeof hindiDraft === 'string' ? hindiDraft : String(title),
    category,
    photoUrl,
    location: {
      lat: location.lat,
      lng: location.lng,
      address: location.address || 'नागरिक द्वारा दर्ज पता',
      landmark: location.landmark || '',
      ward: location.ward || 'वार्ड 12',
    },
    aiAnalysis: aiAnalysisRecord,
    priority: calculatedPriority,
    weather: makeWeatherData(weatherRisk, 'manual'),
    status: 'darj',
    createdAt: now,
    updatedAt: now,
    isLate: false,
    slaHours: finalLevel === 'turant' ? 24 : finalLevel === 'gambhir' ? 48 : 72,
    hoursElapsed: 0,
    isSampleData: false,
  };

  saveComplaintUpdate(newComplaint, {
    actorId: user.id,
    status: newComplaint.status,
    note: 'शिकायत दर्ज की गई।',
    createdAt: now,
  });

  res.status(201).json({
    complaint: newComplaint,
    duplicateMatches: duplicates.map((duplicate) => ({
      id: duplicate.id,
      trackingId: duplicate.trackingId,
      title: duplicate.title,
      status: duplicate.status,
      distanceMeters: Math.round(
        6_371_000 * 2 * Math.asin(Math.sqrt(
          Math.sin(((duplicate.location.lat - location.lat) * Math.PI / 180) / 2) ** 2 +
          Math.cos(location.lat * Math.PI / 180) *
            Math.cos(duplicate.location.lat * Math.PI / 180) *
            Math.sin(((duplicate.location.lng - location.lng) * Math.PI / 180) / 2) ** 2
        ))
      ),
    })),
    message: `आपकी शिकायत संख्या ${newComplaint.trackingId} सफलतापूर्वक दर्ज हो गई है।`,
  });
});

// 6. PATCH Complaint Status & Department ETA Update
app.patch('/api/complaints/:id/status', async (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user) {
    return res.status(401).json({ error: 'लॉगिन आवश्यक है।' });
  }

  const { id } = req.params;
  const complaint = findComplaintById<DbComplaint>(id);
  if (!complaint) {
    return res.status(404).json({ error: 'शिकायत नहीं मिली।' });
  }

  // Check authorization: Admin can update any; Department can update only their department
  if (user.role === 'department' && complaint.category !== user.department) {
    return res.status(403).json({ error: 'आप केवल अपने विभाग की शिकायत पर कार्रवाई कर सकते हैं।' });
  }
  if (user.role === 'nagrik') {
    return res.status(403).json({ error: 'नागरिक शिकायत की स्थिति नहीं बदल सकते।' });
  }

  const { status, departmentEta, departmentNote, resolutionPhotoUrl, resolutionNote } = req.body;
  if (status !== undefined && status !== 'darj' && status !== 'kaam_chalu' && status !== 'ho_gaya') {
    return res.status(400).json({ error: 'शिकायत की मान्य स्थिति चुनें।' });
  }

  if (status === 'ho_gaya') {
    if (typeof resolutionPhotoUrl !== 'string' || !resolutionPhotoUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'शिकायत पूरी करने के लिए समाधान की फोटो अपलोड करना जरूरी है।' });
    }
    const resolutionPhotoMatch = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(resolutionPhotoUrl);
    if (!resolutionPhotoMatch) {
      return res.status(400).json({ error: 'समाधान फोटो का format मान्य नहीं है। कृपया image दोबारा अपलोड करें।' });
    }
    if (resolutionPhotoMatch[2].length % 4 !== 0) {
      return res.status(400).json({ error: 'समाधान फोटो का Base64 डेटा मान्य नहीं है।' });
    }
    if (Buffer.byteLength(resolutionPhotoMatch[2], 'base64') > MAX_UPLOAD_BYTES) {
      return res.status(413).json({ error: 'समाधान फोटो 4 MB से छोटी होनी चाहिए।' });
    }
  }

  if (status) {
    complaint.status = status;
    if (status === 'ho_gaya') {
      complaint.resolvedAt = new Date().toISOString();
      complaint.resolutionPhotoUrl = resolutionPhotoUrl;
      if (resolutionNote) complaint.resolutionNote = resolutionNote;
    }
  }

  if (departmentEta !== undefined) {
    complaint.departmentEta = departmentEta;
  }

  if (departmentNote !== undefined) {
    complaint.departmentNote = departmentNote;
    complaint.departmentAssignedTo = `${user.name}`;
  }

  complaint.updatedAt = new Date().toISOString();
  saveComplaintUpdate(complaint, {
    actorId: user.id,
    status: complaint.status,
    note: departmentNote ?? resolutionNote ?? '',
    resolutionPhotoUrl,
    resolutionNote,
    departmentEta,
    assignedTo: departmentNote !== undefined ? user.name : undefined,
    createdAt: complaint.updatedAt,
  });

  res.json({
    message: 'शिकायत की स्थिति एवं समय सीमा सफलतापूर्वक अपडेट कर दी गई है।',
    complaint,
  });
});

// 7. Municipal Corporation Analytics (Nagar Nigam Dashboard)
app.get('/api/analytics/summary', (req: Request, res: Response) => {
  const user = getUserFromToken(req);
  if (!user || (user.role !== 'nagar_nigam' && user.role !== 'admin')) {
    return res.status(403).json({ error: 'केवल नगर निगम या व्यवस्थापक इस रिपोर्ट को देख सकते हैं।' });
  }

  res.json({
    ...getComplaintAnalytics(),
    sampleDataNote: 'हॉटस्पॉट मानचित्र एवं वार्ड क्लस्टर में कुछ सिमुलेटेड नमूना डेटा (Sample Data) प्रदर्शित है।',
  });
});

app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (error && typeof error === 'object' && 'type' in error) {
    const parserError = error as { type?: string };
    if (parserError.type === 'entity.too.large') {
      return res.status(413).json({ error: 'अनुरोध 6 MB की सीमा से बड़ा है।' });
    }
    if (parserError.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'अनुरोध का JSON मान्य नहीं है।' });
    }
  }
  next(error);
});

// Setup Vite middleware for fullstack SPA
async function setupServer() {
  const normalizedSeedComplaints = seedComplaints.map((complaint) => {
    const similarOpenComplaints = seedComplaints.filter((other) =>
      other.id !== complaint.id &&
      other.status !== 'ho_gaya' &&
      other.category === complaint.category &&
      areNearby(complaint.location, other.location) &&
      descriptionsAreSimilar(complaint.description, other.description)
    ).length;
    const pendingHours = complaint.status === 'ho_gaya'
      ? 0
      : Math.max(0, Math.floor((Date.now() - Date.parse(complaint.createdAt)) / 3_600_000));
    const priority = calculatePriority({
      severity: priorityLevelFromAnalysis(complaint.aiAnalysis.detectedSeverity),
      category: complaint.category,
      weatherRisk: complaint.weather.risk,
      duplicateCount: similarOpenComplaints,
      pendingHours,
      publicSafetyImpact: hasPublicSafetyImpact(complaint.description),
    });
    return {
      ...complaint,
      weather: makeWeatherData(complaint.weather.risk, 'simulated'),
      priority,
      hoursElapsed: pendingHours,
      isLate: complaint.status !== 'ho_gaya' && pendingHours > complaint.slaHours,
    };
  });
  await initializeDatabase(seedUsers, normalizedSeedComplaints);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    app.use(express.static(path.resolve(serverDirectory, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(serverDirectory, 'dist', 'index.html'));
    });
  }

  if (process.env.NODE_ENV === 'production') {
    startLocalImageClassifierWorker();
  }

  app.listen(PORT, () => {
    console.log(`SmartNagar Civic Portal server is running on http://localhost:${PORT}`);
  });
}

setupServer();
