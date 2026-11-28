import React, { useState, useEffect, useRef } from 'react';
import {
  Complaint,
  User,
  PriorityLevel,
  DepartmentType,
  CivicImageCategory,
  LocalImagePrediction,
  WeatherRisk,
} from '../types';
import { checkImageBlur, BlurCheckResult } from '../lib/blurDetection';
import {
  complaintCategoryForDepartmentType,
  generateHindiComplaint,
} from '../lib/complaintEngine';
import {
  calculatePriority,
  hasPublicSafetyImpact,
  makeWeatherData,
} from '../lib/priorityEngine';
import { Language, TranslationBoundary } from '../Language';
import {
  Camera,
  Upload,
  MapPin,
  CloudRain,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Send,
  FileText,
  Shield,
  Layers,
  ChevronRight,
  Info,
  RefreshCw,
  Eye,
  Mic,
  MicOff,
} from 'lucide-react';

const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const AI_DIAGNOSIS_TIMEOUT_MS = 95_000;

async function readApiResponse(response: Response) {
  const body = await response.text();
  if (!body.trim()) {
    throw new Error(
      `सर्वर से खाली जवाब मिला (HTTP ${response.status})। कृपया कुछ देर बाद फिर कोशिश करें।`
    );
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(
      `सर्वर से मान्य जवाब नहीं मिला (HTTP ${response.status})। कृपया कुछ देर बाद फिर कोशिश करें।`
    );
  }
}

interface SpeechRecognitionResultLike extends ArrayLike<{ transcript: string }> {
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

const IMAGE_CATEGORY_LABELS: Record<CivicImageCategory, string> = {
  pothole: 'सड़क गड्ढा (Pothole)',
  garbage: 'कचरा (Garbage)',
  drainage: 'जल निकासी (Drainage)',
  streetlight_electrical: 'स्ट्रीटलाइट / बिजली (Streetlight / Electrical)',
};

function isDepartmentType(value: unknown): value is DepartmentType {
  return value === 'sadak' || value === 'safai' || value === 'bijli' || value === 'jal';
}

interface NagrikViewProps {
  currentUser: User;
  diagnosisToken: string;
  onDiagnosisTokenChange: (token: string) => void;
  onComplaintCreated: () => void;
  complaints: Complaint[];
  loadingComplaints: boolean;
  language: Language;
}

export const NagrikView: React.FC<NagrikViewProps> = ({
  currentUser,
  diagnosisToken,
  onDiagnosisTokenChange,
  onComplaintCreated,
  complaints,
  loadingComplaints,
  language,
}) => {
  const maxPhotoSizeBytes = 4 * 1024 * 1024;
  const [activeTab, setActiveTab] = useState<'create' | 'my_complaints'>('create');

  // Form states
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [blurResult, setBlurResult] = useState<BlurCheckResult | null>(null);
  const [blurWarningDismissed, setBlurWarningDismissed] = useState(false);
  const [issueNotes, setIssueNotes] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [complaintDescription, setComplaintDescription] = useState('');
  const [departmentName, setDepartmentName] = useState('');
  const [suggestedAction, setSuggestedAction] = useState('');
  const [classificationConfidence, setClassificationConfidence] = useState<number | null>(null);
  const [classificationNotice, setClassificationNotice] = useState<string | null>(null);
  const [imagePrediction, setImagePrediction] = useState<LocalImagePrediction | null>(null);
  const [manualCategoryConfirmed, setManualCategoryConfirmed] = useState(false);
  const requiresManualCategory = Boolean(
    imagePrediction && imagePrediction.status !== 'predicted' && !manualCategoryConfirmed
  );

  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiDiagnosed, setAiDiagnosed] = useState<any | null>(null);
  const [diagnosisSource, setDiagnosisSource] = useState<'local' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DepartmentType>('sadak');
  const [hindiDraft, setHindiDraft] = useState('');
  const [locationText, setLocationText] = useState('हजरतगंज मेन रोड, पिलर सं. 44, वार्ड 12');
  const [ward, setWard] = useState('वार्ड 12 - हजरतगंज');
  const [lat, setLat] = useState(26.8524);
  const [lng, setLng] = useState(80.9412);
  const [gettingLocation, setGettingLocation] = useState(false);

  const [weatherRisk, setWeatherRisk] = useState<WeatherRisk>('normal');
  const [weatherData, setWeatherData] = useState(() => makeWeatherData('normal'));
  const [priorityBreakdown, setPriorityBreakdown] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const speechRecognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => () => speechRecognitionRef.current?.stop(), []);

  const toggleIssueDictation = () => {
    if (isListening) {
      speechRecognitionRef.current?.stop();
      return;
    }

    const speechWindow = window as SpeechRecognitionWindow;
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechError('इस ब्राउज़र में आवाज़ से लिखने की सुविधा उपलब्ध नहीं है।');
      return;
    }

    setSpeechError(null);
    const recognition = new Recognition();
    recognition.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .slice(event.resultIndex)
        .filter((result) => result.isFinal)
        .map((result) => result[0].transcript.trim())
        .filter(Boolean)
        .join(' ');
      if (transcript) {
        setIssueNotes((current) => `${current.trim()}${current.trim() ? ' ' : ''}${transcript}`);
      }
    };
    recognition.onerror = (event) => {
      setSpeechError(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'माइक की अनुमति दें, फिर दोबारा कोशिश करें।'
          : 'आवाज़ समझने में समस्या हुई। कृपया दोबारा कोशिश करें।'
      );
      setIsListening(false);
    };
    recognition.onend = () => setIsListening(false);
    speechRecognitionRef.current = recognition;

    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setSpeechError('माइक शुरू नहीं हो सका। कृपया दोबारा कोशिश करें।');
    }
  };

  // Sample photos for 1-click easy testing in browser/iframe
  const sampleCivicPhotos = [
    {
      title: 'सड़क गड्ढा (Pothole)',
      cat: 'sadak' as DepartmentType,
      url: 'https://images.unsplash.com/photo-1515162816999-a0c47dc192f7?auto=format&fit=crop&w=600&q=80',
    },
    {
      title: 'कचरा ढेर (Garbage)',
      cat: 'safai' as DepartmentType,
      url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
    },
    {
      title: 'लटकता बिजली तार (Electric Wire)',
      cat: 'bijli' as DepartmentType,
      url: 'https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=600&q=80',
    },
    {
      title: 'ओवरफ्लो नाला (Sewer Overflow)',
      cat: 'jal' as DepartmentType,
      url: 'https://images.unsplash.com/photo-1618477388954-7852f32655ec?auto=format&fit=crop&w=600&q=80',
    },
  ];

  // Handle Photo selection & Browser Blur Detection
  const handlePhotoSelect = async (dataUrl: string, notes = issueNotes) => {
    setPhotoBase64(dataUrl);
    setBlurWarningDismissed(false);
    setSubmitSuccess(null);
    setAiDiagnosed(null);
    setAiError(null);
    setDiagnosisSource(null);
    setComplaintDescription('');
    setDepartmentName('');
    setSuggestedAction('');
    setClassificationConfidence(null);
    setClassificationNotice(null);
    setImagePrediction(null);
    setManualCategoryConfirmed(false);

    // 1. Browser Photo Quality Check
    const quality = await checkImageBlur(dataUrl);
    setBlurResult(quality);

    // 2. Run the local rule-based diagnosis
    triggerAiDiagnosis(dataUrl, notes);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAiError('कृपया JPG, PNG या WEBP फोटो चुनें।');
      return;
    }
    if (file.size > maxPhotoSizeBytes) {
      setAiError('फोटो 4 MB से छोटी होनी चाहिए।');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      if (typeof dataUrl !== 'string') {
        setAiError('चुनी गई फोटो पढ़ी नहीं जा सकी। कृपया दूसरी फोटो चुनें।');
        return;
      }
      void handlePhotoSelect(dataUrl);
    };
    reader.onerror = () => setAiError('चुनी गई फोटो पढ़ी नहीं जा सकी। कृपया दूसरी फोटो चुनें।');
    reader.readAsDataURL(file);
  };

  // Convert remote sample image to base64
  const handleSamplePhoto = async (url: string, title: string, sampleCategory: DepartmentType) => {
    setIssueNotes(title);
    setCategory(sampleCategory);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS) });
      if (!res.ok) {
        throw new Error(`Sample photo download failed (${res.status}).`);
      }
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) {
        throw new Error('Sample URL did not return an image.');
      }
      if (blob.size > maxPhotoSizeBytes) {
        setAiError('नमूना फोटो 4 MB सीमा से बड़ी है। कृपया दूसरी फोटो अपलोड करें।');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          handlePhotoSelect(reader.result, title);
        } else {
          setAiError('नमूना फोटो पढ़ी नहीं जा सकी। कृपया अपनी फोटो अपलोड करें।');
        }
      };
      reader.readAsDataURL(blob);
    } catch (error) {
      console.error('Sample photo download failed:', error);
      setAiError('नमूना फोटो लोड नहीं हुई। कृपया अपनी फोटो अपलोड करके प्रयास करें।');
    }
  };

  // Call the server-side local diagnosis endpoint
  const triggerAiDiagnosis = async (imgBase64: string, notes: string) => {
    setAnalyzingAi(true);
    try {
      const requestDiagnosis = (token: string) =>
        fetch('/api/ai/diagnose', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: imgBase64,
            userNotes: notes,
            category,
            weatherRisk,
          }),
          signal: AbortSignal.timeout(AI_DIAGNOSIS_TIMEOUT_MS),
        });

      let res = await requestDiagnosis(diagnosisToken);
      if (res.status === 401) {
        const sessionRes = await fetch('/api/auth/diagnosis-session', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentUser.id}` },
        });
        const sessionData = await readApiResponse(sessionRes);
        if (!sessionRes.ok || typeof sessionData.diagnosisToken !== 'string') {
          throw new Error(sessionData.error || 'लॉगिन सत्र समाप्त हो गया है। कृपया दोबारा लॉगिन करें।');
        }

        onDiagnosisTokenChange(sessionData.diagnosisToken);
        res = await requestDiagnosis(sessionData.diagnosisToken);
      }

      const data = await readApiResponse(res);
      if (!res.ok) {
        throw new Error(data.error || 'समस्या विश्लेषण नहीं हो पाया। कृपया दोबारा प्रयास करें।');
      }
      if (!data.aiAnalysis) {
        throw new Error('मान्य समस्या विश्लेषण नहीं मिला। कृपया दोबारा प्रयास करें।');
      }
      setAiDiagnosed(data.aiAnalysis);
      if (data.aiProvider === 'local') {
        setDiagnosisSource('local');
      }
      const prediction = data.imagePrediction as LocalImagePrediction | undefined;
      setImagePrediction(prediction || null);
      const classification = data.classification;
      if (classification && typeof classification.confidence === 'number') {
        setClassificationConfidence(classification.confidence);
        if (prediction?.status === 'predicted' && prediction.departmentType) {
          setCategory(prediction.departmentType);
          setClassificationNotice(null);
        } else if (classification.status === 'classified' && isDepartmentType(classification.departmentType)) {
          setCategory(classification.departmentType);
          setClassificationNotice(null);
        } else if (classification.category) {
          setClassificationNotice(null);
        } else {
          setClassificationNotice('श्रेणी स्पष्ट नहीं हुई। कृपया विभाग स्वयं चुनें और शिकायत जाँचें।');
        }
      } else if (prediction?.status === 'predicted' && prediction.departmentType) {
        setCategory(prediction.departmentType);
        setClassificationNotice(null);
      } else if (!prediction) {
        setCategory(data.aiAnalysis.category);
        setClassificationNotice(null);
      }
      const complaint = data.complaint || data.aiAnalysis;
      setTitle(complaint.title || data.aiAnalysis.problemTitle);
      setComplaintDescription(complaint.hindiDescription || data.aiAnalysis.hindiDescription || '');
      setDepartmentName(complaint.departmentName || data.aiAnalysis.departmentName || '');
      setSuggestedAction(complaint.suggestedAction || data.aiAnalysis.suggestedAction || '');
      setHindiDraft(complaint.hindiDraft || data.aiAnalysis.hindiDraft);
      setWeatherData(data.weather);
      setPriorityBreakdown(data.priority);
    } catch (err) {
      console.error('Diagnosis failed:', err);
      setAiError(err instanceof Error ? err.message : 'समस्या विश्लेषण नहीं हो पाया। कृपया दोबारा प्रयास करें।');
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleManualSeverityCorrection = (level: PriorityLevel) => {
    if (!aiDiagnosed) return;

    setAiDiagnosed((current: typeof aiDiagnosed) => ({
      ...current,
      severity: level,
      severityReason: `नागरिक द्वारा गंभीरता को ${getPriorityBadge(level).label} में संशोधित किया गया।`,
    }));
    setPriorityBreakdown(calculatePriority({
      severity: level,
      category,
      weatherRisk,
      duplicateCount: 0,
      pendingHours: 0,
      publicSafetyImpact: hasPublicSafetyImpact(issueNotes || complaintDescription),
    }));
  };

  const handleWeatherRiskChange = (risk: WeatherRisk) => {
    setWeatherRisk(risk);
    setWeatherData(makeWeatherData(risk));
    if (aiDiagnosed) {
      setPriorityBreakdown(calculatePriority({
        severity: aiDiagnosed.severity as PriorityLevel,
        category,
        weatherRisk: risk,
        duplicateCount: 0,
        pendingHours: 0,
        publicSafetyImpact: hasPublicSafetyImpact(issueNotes || complaintDescription),
      }));
    }
  };

  const handleManualCategoryCorrection = (selected: DepartmentType) => {
    const generated = generateHindiComplaint(complaintCategoryForDepartmentType(selected));
    setCategory(selected);
    setManualCategoryConfirmed(true);
    setClassificationNotice(null);
    setTitle(generated.title);
    setComplaintDescription(generated.hindiDescription);
    setHindiDraft(generated.hindiDraft);
    setDepartmentName(generated.departmentName);
    setSuggestedAction(generated.suggestedAction);
    if (aiDiagnosed) {
      setPriorityBreakdown(calculatePriority({
        severity: aiDiagnosed.severity as PriorityLevel,
        category: selected,
        weatherRisk,
        duplicateCount: 0,
        pendingHours: 0,
        publicSafetyImpact: hasPublicSafetyImpact(issueNotes || complaintDescription),
      }));
    }
    setAiDiagnosed((current: typeof aiDiagnosed) =>
      current
        ? {
            ...current,
            category: selected,
            detectedCategory: selected,
            problemIdentified: generated.title,
            hindiDescription: generated.hindiDescription,
            hindiDraft: generated.hindiDraft,
            departmentName: generated.departmentName,
            suggestedAction: generated.suggestedAction,
          }
        : current
    );
  };

  // Browser Geolocation
  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      alert('ब्राउज़र में GPS उपलब्ध नहीं है। डिफ़ॉल्ट वार्ड सेट किया गया।');
      return;
    }
    setGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        setLocationText(`GPS निर्देशांक: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
        setGettingLocation(false);
      },
      () => {
        setGettingLocation(false);
        setLocationText('हजरतगंज चौराहा, निकट मेट्रो स्टेशन, वार्ड 12');
      },
      { timeout: 5000 }
    );
  };

  // Submit Complaint
  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoBase64) {
      alert('कृपया समस्या की फोटो खींचें या अपलोड करें।');
      return;
    }
    if (requiresManualCategory) {
      alert('कृपया पहले विभाग मैन्युअल रूप से चुनें या पुष्टि करें।');
      return;
    }

    setSubmitting(true);
    try {
      const token = currentUser.id;
      const res = await fetch('/api/complaints', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title,
          description: complaintDescription || issueNotes || title,
          hindiDraft,
          category,
          photoUrl: photoBase64,
          location: {
            lat,
            lng,
            address: locationText,
            ward,
          },
          aiAnalysis: aiDiagnosed || {
            problemIdentified: title,
            detectedSeverity: priorityBreakdown?.level || 'madhyam',
            detectedCategory: category,
            severityReason: 'नागरिक द्वारा दर्ज समस्या',
            aiEstimatedDays: 2,
            aiEtaText: 'स्थानीय नियमों का अनुमान: 2 दिन (विभागीय पुष्टि आवश्यक)',
          },
          priority: priorityBreakdown,
          weatherRisk,
        }),
      });

      const data = await readApiResponse(res);
      if (!res.ok) throw new Error(data.error || 'शिकायत दर्ज नहीं हो सकी');

      setSubmitSuccess(data.message || 'शिकायत सफलतापूर्वक दर्ज हो गई!');
      onComplaintCreated();
      // Switch to my complaints tab after brief delay
      setTimeout(() => {
        setActiveTab('my_complaints');
        setPhotoBase64(null);
        setAiDiagnosed(null);
        setSubmitSuccess(null);
      }, 1800);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const getPriorityBadge = (level?: PriorityLevel) => {
    switch (level) {
      case 'turant':
        return { label: 'तुरंत (Immediate)', bg: 'bg-red-500 text-white' };
      case 'gambhir':
        return { label: 'गंभीर (High)', bg: 'bg-orange-500 text-white' };
      case 'madhyam':
        return { label: 'मध्यम (Medium)', bg: 'bg-amber-500 text-white' };
      default:
        return { label: 'सामान्य (Low)', bg: 'bg-blue-500 text-white' };
    }
  };

  return (
    <TranslationBoundary language={language}>
    <div className="space-y-6">
      {/* Citizen Navigation Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab('create')}
          className={`py-3 px-6 font-bold text-sm border-b-2 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'create'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Camera className="w-4 h-4" />
          <span>नई शिकायत दर्ज करें (New Complaint)</span>
        </button>
        <button
          onClick={() => setActiveTab('my_complaints')}
          className={`py-3 px-6 font-bold text-sm border-b-2 flex items-center gap-2 cursor-pointer transition-all ${
            activeTab === 'my_complaints'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>मेरी शिकायतें (My Complaints)</span>
          <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-700 font-bold">
            {complaints.length}
          </span>
        </button>
      </div>

      {activeTab === 'create' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left Column: Photo capture, quality check & sample picker */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <h3 className="font-bold text-sm text-slate-900 mb-2 flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-600" />
                1. समस्या की फोटो लें या अपलोड करें
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                फोटो की स्थानीय जाँच होगी; स्पष्टता ब्राउज़र में जाँची जाएगी।
              </p>

              <div className="mb-4">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="issue-notes" className="text-xs font-bold text-slate-700">
                    समस्या का विवरण (स्थानीय नियम-आधारित सुझाव के लिए)
                  </label>
                  <button
                    type="button"
                    onClick={toggleIssueDictation}
                    aria-label={isListening ? 'आवाज़ से लिखना बंद करें' : 'आवाज़ से लिखें'}
                    aria-pressed={isListening}
                    className={`shrink-0 rounded-lg border px-3 py-1.5 flex items-center gap-1.5 text-xs font-bold shadow-sm transition-colors ${
                      isListening
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100'
                    }`}
                  >
                    {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {isListening ? 'बंद करें' : 'बोलकर लिखें'}
                  </button>
                </div>
                <textarea
                  id="issue-notes"
                  rows={2}
                  value={issueNotes}
                  onChange={(event) => setIssueNotes(event.target.value)}
                  placeholder="जैसे: सड़क पर गहरा गड्ढा, बिजली का खुला तार, नाले में जलभराव या कचरे का ढेर"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
                {speechError && (
                  <span role="alert" className="mt-1 block text-[10px] text-rose-700">
                    {speechError}
                  </span>
                )}
                <span className="mt-1 block text-[10px] text-slate-500">
                  स्थानीय मॉडल उपलब्ध होने पर फोटो का वर्गीकरण करेगा। विवरण से नियम-आधारित सुझाव भी मिलेगा।
                </span>
              </div>

              {/* Photo Box */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-4 text-center cursor-pointer transition-all ${
                  photoBase64
                    ? 'border-blue-500 bg-blue-50/20'
                    : 'border-slate-300 hover:border-blue-400 bg-slate-50 hover:bg-slate-100/60'
                }`}
              >
                {photoBase64 ? (
                  <div className="relative">
                    <img
                      src={photoBase64}
                      alt="Civic Issue"
                      className="w-full h-56 object-cover rounded-xl shadow-xs"
                    />
                    <div className="absolute bottom-2 right-2 bg-slate-900/80 text-white text-[10px] px-2.5 py-1 rounded-md backdrop-blur-xs">
                      फोटो बदलने के लिए क्लिक करें
                    </div>
                  </div>
                ) : (
                  <div className="py-8 space-y-3">
                    <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center mx-auto">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-blue-600">फोटो चुनें या यहाँ खींचें</span>
                      <p className="text-[11px] text-slate-400 mt-0.5">JPG, PNG, WEBP (अधिकतम 4 MB)</p>
                    </div>
                  </div>
                )}
                {classificationNotice && (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs">
                    {classificationNotice}
                  </div>
                )}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                />
              </div>
              {photoBase64 && (
                <div
                  aria-live="polite"
                  className={`mt-3 p-3 rounded-xl border text-xs ${
                    imagePrediction?.status === 'predicted'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="font-bold mb-1">स्थानीय फोटो वर्गीकरण</div>
                  {analyzingAi && !imagePrediction && (
                    <p>फोटो का स्थानीय वर्गीकरण चल रहा है...</p>
                  )}
                  {imagePrediction?.status === 'predicted' && imagePrediction.category && (
                    <p>
                      फोटो से पहचानी गई समस्या: {IMAGE_CATEGORY_LABELS[imagePrediction.category]}
                      {' · '}भरोसा {Math.round(imagePrediction.confidence * 100)}%
                    </p>
                  )}
                  {imagePrediction?.status === 'low_confidence' && (
                    <p>
                      संभावित समस्या (कम भरोसा):{' '}
                      {imagePrediction.candidateCategory
                        ? IMAGE_CATEGORY_LABELS[imagePrediction.candidateCategory]
                        : 'स्पष्ट नहीं'}
                      {' · '}भरोसा {Math.round(imagePrediction.confidence * 100)}%।
                      {manualCategoryConfirmed
                        ? ' विभाग मैन्युअली चुना गया; कृपया जाँचें।'
                        : ' कृपया नीचे विभाग स्वयं चुनें।'}
                    </p>
                  )}
                  {imagePrediction?.status === 'unavailable' && (
                    <p>
                      स्थानीय इमेज मॉडल उपलब्ध नहीं है।
                      {imagePrediction.reasonCode && (
                        <span className="block mt-1 text-[10px] opacity-80">
                          तकनीकी कारण: {imagePrediction.reasonCode}
                        </span>
                      )}
                      {manualCategoryConfirmed
                        ? ' विभाग मैन्युअली चुना गया; कृपया जाँचें।'
                        : ' कृपया नीचे विभाग स्वयं चुनें।'}
                    </p>
                  )}
                  {imagePrediction?.status === 'invalid_image' && (
                    <p>मॉडल फोटो पढ़ नहीं पाया। कृपया दूसरी फोटो चुनें और विभाग स्वयं जाँचें।</p>
                  )}
                </div>
              )}
              <input
                type="file"
                ref={cameraInputRef}
                onChange={handleFileUpload}
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="hidden"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  गैलरी से चुनें
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-3 py-2.5 bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 rounded-xl text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  कैमरा खोलें
                </button>
              </div>
              {/* Browser Photo Quality Warning (if blurry) */}
              {blurResult && blurResult.isBlurry && !blurWarningDismissed && (
                <div className="mt-3 p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 space-y-2 animate-in fade-in">
                  <div className="flex items-start gap-2 font-bold text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>फोटो गुणवत्ता चेतावनी (Quality Check: Score {blurResult.score}/100)</span>
                  </div>
                  <p className="text-[11px] text-amber-800 leading-relaxed">
                    {blurResult.warningMessage ||
                      '⚠️ फोटो धुंधली (Blurry) या कम रोशनी वाली लग रही है। विभाग को समस्या स्पष्ट समझने में परेशानी हो सकती है।'}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold"
                    >
                      पुनः साफ़ फोटो लें
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlurWarningDismissed(true)}
                      className="px-3 py-1 bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 rounded-lg text-[11px]"
                    >
                      इसी फोटो के साथ आगे बढ़ें
                    </button>
                  </div>
                </div>
              )}

              {/* Quality pass chip */}
              {blurResult && !blurResult.isBlurry && (
                <div className="mt-2 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>फोटो स्पष्ट है (गुणवत्ता स्कोर: {blurResult.score}/100)</span>
                </div>
              )}

              {/* Sample Civic Photos Picker for Fast Demo */}
              <div className="mt-4 pt-4 border-t border-slate-100">
                <span className="text-[11px] font-bold text-slate-600 block mb-2">
                  या त्वरित परीक्षण हेतु नमूना फोटो चुनें:
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {sampleCivicPhotos.map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSamplePhoto(s.url, s.title, s.cat)}
                      className="p-2 text-left rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition-all text-xs flex items-center gap-2"
                    >
                      <img src={s.url} alt={s.title} className="w-8 h-8 rounded-lg object-cover" />
                      <span className="font-semibold text-[11px] text-slate-800 leading-tight">
                        {s.title}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <label className="block text-xs font-bold text-slate-800 mb-2">
                स्थानीय मौसम जोखिम चुनें
                <select
                  value={weatherRisk}
                  onChange={(event) => handleWeatherRiskChange(event.target.value as WeatherRisk)}
                  className="mt-2 w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white"
                >
                  <option value="normal">सामान्य मौसम</option>
                  <option value="light_rain">हल्की वर्षा</option>
                  <option value="heavy_rain">भारी वर्षा</option>
                  <option value="flood">बाढ़ जोखिम</option>
                </select>
              </label>
              <p className="text-[11px] text-slate-500">
                यह जोखिम नागरिक द्वारा मैन्युअल रूप से चुना गया है; यह लाइव मौसम पूर्वानुमान नहीं है।
              </p>
            </div>

            {/* Local weather-risk factor */}
            {weatherData && (
              <div className="bg-gradient-to-br from-sky-500 to-blue-700 text-white p-4 rounded-2xl shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-100 flex items-center gap-1.5">
                    <CloudRain className="w-4 h-4" />
                    स्थानीय मौसम जोखिम
                  </span>
                  <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-md font-semibold">
                    {weatherData.source === 'manual' ? 'मैन्युअल चयन' : 'सिम्युलेटेड नमूना'}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-sm">{weatherData.label}</div>
                  {priorityBreakdown?.weatherPoints > 0 && (
                    <div className="mt-2 bg-amber-400 text-amber-950 font-bold px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      प्राथमिकता स्कोर में मौसम प्रभाव: +{priorityBreakdown.weatherPoints} अंक
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Local diagnosis, Hindi draft & submission form */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-600" />
                  2. स्थानीय समस्या विश्लेषण एवं प्रारूप
                </h3>
                {classificationConfidence !== null && (
                  <span className="text-[11px] text-slate-600 font-semibold">
                    विवरण वर्गीकरण भरोसा: {Math.round(classificationConfidence * 100)}%
                  </span>
                )}
                {analyzingAi && (
                  <span className="text-xs text-purple-600 font-semibold flex items-center gap-1 animate-pulse">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    विवरण के आधार पर स्थानीय नियम समस्या का वर्गीकरण कर रहे हैं...
                  </span>
                )}
                {!analyzingAi && diagnosisSource === 'local' && (
                  <span className="text-xs text-emerald-700 font-semibold">स्थानीय नियम-आधारित सुझाव</span>
                )}
              </div>

              {aiError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{aiError}</span>
                </div>
              )}

              {submitSuccess && (
                <div className="p-4 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl text-sm flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="font-bold">{submitSuccess}</div>
                </div>
              )}

              <form onSubmit={handleSubmitComplaint} className="space-y-4">
                {/* Title */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    समस्या का शीर्षक (Problem Title)
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="विवरण के आधार पर सुझाव मिलेगा; चाहें तो स्वयं लिखें"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none font-medium"
                  />
                </div>

                {/* Category & Severity row */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      संबंधित विभाग (Assigned Department)
                    </label>
                    <select
                      value={category}
                      onChange={(e) => handleManualCategoryCorrection(e.target.value as DepartmentType)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none font-semibold bg-white"
                    >
                      <option value="sadak">सड़क एवं PWD (Roads & Potholes)</option>
                      <option value="safai">सफाई एवं कचरा प्रबंधन (Sanitation)</option>
                      <option value="bijli">विद्युत एवं स्ट्रीटलाइट (Electricity)</option>
                      <option value="jal">जल संस्थान एवं नाला (Water & Drainage)</option>
                    </select>
                    {departmentName && (
                      <p className="mt-1 text-[11px] text-slate-500">{departmentName}</p>
                    )}
                    {requiresManualCategory && (
                      <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900">
                        <p>मॉडल भरोसेमंद परिणाम नहीं दे पाया। कृपया विभाग चुनें या पुष्टि करें।</p>
                        <button
                          type="button"
                          onClick={() => handleManualCategoryCorrection(category)}
                          className="mt-2 px-2.5 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-md font-bold"
                        >
                          मौजूदा विभाग की मैन्युअल पुष्टि करें
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      गंभीरता एवं प्राथमिकता स्तर (Severity)
                    </label>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-3 py-2 text-xs font-bold rounded-xl flex-1 text-center ${
                          getPriorityBadge(priorityBreakdown?.level || aiDiagnosed?.severity).bg
                        }`}
                      >
                        {getPriorityBadge(priorityBreakdown?.level || aiDiagnosed?.severity).label}
                      </span>
                      {priorityBreakdown && (
                        <span className="text-xs font-extrabold text-slate-700 px-2 py-1 bg-slate-100 rounded-lg">
                          स्कोर: {priorityBreakdown.totalScore}
                        </span>
                      )}
                    </div>
                    <label className="mt-2 block text-[11px] font-semibold text-slate-600">
                      गंभीरता सुधारें (Manual correction)
                      <select
                        value={aiDiagnosed?.severity || 'madhyam'}
                        onChange={(event) =>
                          handleManualSeverityCorrection(event.target.value as PriorityLevel)
                        }
                        disabled={!aiDiagnosed}
                        className="mt-1 w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white disabled:bg-slate-100"
                      >
                        <option value="kam">कम (Low)</option>
                        <option value="madhyam">मध्यम (Medium)</option>
                        <option value="gambhir">उच्च (High)</option>
                        <option value="turant">गंभीर (Critical)</option>
                      </select>
                    </label>
                  </div>
                </div>

                {/* Local rule explanation */}
                {aiDiagnosed?.severityReason && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 space-y-1">
                    <span className="font-bold text-slate-900 flex items-center gap-1">
                      <Info className="w-3.5 h-3.5 text-blue-600" /> सुझाव का कारण:
                    </span>
                    <p className="text-slate-600">{aiDiagnosed.severityReason}</p>
                  </div>
                )}

                {priorityBreakdown && (
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-950">
                    <strong>प्राथमिकता कारक:</strong>
                    <div className="mt-1 grid grid-cols-2 gap-1">
                      <span>गंभीरता: +{priorityBreakdown.severityPoints}</span>
                      <span>मौसम जोखिम: +{priorityBreakdown.weatherPoints}</span>
                      <span>समान शिकायतें: +{priorityBreakdown.duplicatePoints}</span>
                      <span>लंबित अवधि: +{priorityBreakdown.pendingDaysPoints}</span>
                      <span>सार्वजनिक सुरक्षा: +{priorityBreakdown.publicSafetyPoints}</span>
                    </div>
                    <p className="mt-1 text-[11px]">{priorityBreakdown.reason}</p>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    हिंदी में शिकायत का विवरण
                  </label>
                  <textarea
                    rows={3}
                    value={complaintDescription}
                    onChange={(event) => setComplaintDescription(event.target.value)}
                    placeholder="शिकायत का विवरण स्थानीय नियमों से तैयार होगा..."
                    className="w-full p-3 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                {suggestedAction && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
                    <strong>सुझाई गई विभागीय कार्रवाई:</strong> {suggestedAction}
                  </div>
                )}

                {/* Local estimate with a clear non-binding label */}
                <div className="p-3.5 bg-sky-50/70 border border-sky-200 rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Clock className="w-5 h-5 text-sky-700 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-sky-950">
                        {aiDiagnosed?.aiEtaText || 'स्थानीय नियमों का अनुमान: 2 दिन'}
                      </div>
                      <div className="text-[11px] font-semibold text-amber-700">
                        ⚠️ यह केवल अनुमान है, विभागीय समय-सीमा नहीं
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] bg-sky-200/60 text-sky-900 font-bold px-2 py-1 rounded-md">
                    अनुमानित
                  </span>
                </div>

                {/* Location with GPS button */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    स्थान / वार्ड / लैंडमार्क (Location)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        required
                        value={locationText}
                        onChange={(e) => setLocationText(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleGetLocation}
                      disabled={gettingLocation}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span>{gettingLocation ? 'खोज रहा...' : 'GPS स्थान'}</span>
                    </button>
                  </div>
                </div>

                {/* Auto Hindi Draft for Nagar Nigam */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      हिंदी में तैयार शिकायत पत्र (Hindi Draft)
                    </label>
                    <span className="text-[10px] text-purple-600 font-semibold">
                      स्थानीय नियमों से तैयार प्रारूप (संपादनीय)
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={hindiDraft}
                    onChange={(e) => setHindiDraft(e.target.value)}
                    placeholder="समस्या के विवरण के आधार पर स्थानीय नियम प्रारूप तैयार करेंगे..."
                    className="w-full p-3 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:outline-none font-sans text-slate-800 leading-relaxed"
                  />
                </div>

                {/* Submit button */}
                <button
                  type="submit"
                  disabled={submitting || !photoBase64 || requiresManualCategory}
                  className="w-full py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? (
                    'शिकायत दर्ज हो रही है...'
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>शिकायत दर्ज करें (Submit Complaint)</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        </div>
      ) : (
        /* My Complaints Tab */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">मेरी दर्ज शिकायतें (My Complaints)</h2>
              <p className="text-xs text-slate-500">
                निजता नियम: यहाँ केवल आपकी स्वयं की शिकायतें दिखाई देती हैं। अन्य नागरिकों की शिकायतें अगोचर हैं।
              </p>
            </div>
            <button
              onClick={() => setActiveTab('create')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs"
            >
              + नई शिकायत
            </button>
          </div>

          {loadingComplaints ? (
            <div className="p-12 text-center text-slate-500 text-sm">शिकायतें लोड हो रही हैं...</div>
          ) : complaints.length === 0 ? (
            <div className="p-12 bg-white rounded-2xl border border-slate-200 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <FileText className="w-6 h-6" />
              </div>
              <div className="font-bold text-slate-800 text-sm">अभी आपकी कोई शिकायत दर्ज नहीं है</div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                सड़क, सफाई, बिजली या पानी की किसी भी समस्या की फोटो खींचकर दर्ज करें।
              </p>
              <button
                onClick={() => setActiveTab('create')}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold"
              >
                पहली शिकायत दर्ज करें
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {complaints.map((c) => {
                const priorityBadge = getPriorityBadge(c.priority?.level);
                return (
                  <div
                    key={c.id}
                    className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {/* Card Header */}
                      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                        <div>
                          <span className="text-xs font-mono font-bold text-slate-700">
                            {c.trackingId}
                          </span>
                          <span className="text-[11px] text-slate-400 block">
                            {new Date(c.createdAt).toLocaleDateString('hi-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${priorityBadge.bg}`}
                        >
                          {priorityBadge.label} (स्कोर: {c.priority?.totalScore})
                        </span>
                      </div>

                      {/* Card Body */}
                      <div className="p-4 space-y-3">
                        <div className="flex gap-3">
                          <img
                            src={c.photoUrl}
                            alt={c.title}
                            className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                          <div className="space-y-1">
                            <h4 className="text-sm font-bold text-slate-900 leading-tight">
                              {c.title}
                            </h4>
                            <div className="text-xs text-slate-500 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              <span className="truncate">{c.location?.address}</span>
                            </div>
                            <div className="text-[11px] font-semibold text-indigo-700">
                              विभाग: {c.category === 'sadak' ? 'सड़क एवं PWD' : c.category === 'safai' ? 'सफाई प्रबंधन' : c.category === 'bijli' ? 'विद्युत विभाग' : 'जल संस्थान'}
                            </div>
                          </div>
                        </div>

                        {/* Estimated Time (Department Official vs AI Estimate) */}
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                          {c.departmentEta ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                <span>विभाग द्वारा निर्धारित समय: {c.departmentEta}</span>
                              </div>
                              <span className="text-[10px] text-slate-500">
                                अधिकारी: {c.departmentAssignedTo || 'विभागीय दल'}
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 font-bold text-sky-900">
                                <Clock className="w-4 h-4 text-sky-600" />
                                <span>{c.aiAnalysis?.aiEtaText || 'स्थानीय नियमों का अनुमान: 2 दिन'}</span>
                              </div>
                              <div className="text-[10px] font-bold text-amber-700">
                                ⚠️ यह केवल अनुमान है, विभागीय समय-सीमा नहीं
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Status timeline */}
                        <div className="pt-2">
                          <div className="text-[11px] font-bold text-slate-700 mb-2">स्थिति प्रगति (Status):</div>
                          <div className="flex items-center gap-1 text-[11px]">
                            {/* Step 1: Darj */}
                            <div
                              className={`flex-1 text-center py-1.5 rounded-lg font-bold ${
                                c.status === 'darj'
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              दर्ज (Registered)
                            </div>
                            <ChevronRight className="w-3 h-3 text-slate-300 shrink-0" />
                            {/* Step 2: Kaam Chalu */}
                            <div
                              className={`flex-1 text-center py-1.5 rounded-lg font-bold ${
                                c.status === 'kaam_chalu'
                                  ? 'bg-amber-500 text-white'
                                  : c.status === 'ho_gaya'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              काम चालू (In Progress)
                            </div>
                            <ChevronRight className="w-3 h-3 text-slate-300 shrink-0" />
                            {/* Step 3: Ho Gaya */}
                            <div
                              className={`flex-1 text-center py-1.5 rounded-lg font-bold ${
                                c.status === 'ho_gaya'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              हो गया (Resolved)
                            </div>
                          </div>
                        </div>

                        {/* Resolution Note if resolved */}
                        {c.status === 'ho_gaya' && (
                          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                            <div className="font-bold flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              समाधान विवरण:
                            </div>
                            <p className="text-[11px] text-emerald-800">{c.resolutionNote || 'कार्य सफलतापूर्वक संपन्न हुआ।'}</p>
                            {c.resolutionPhotoUrl && (
                              <img
                                src={c.resolutionPhotoUrl}
                                alt="Resolution"
                                className="w-full h-28 object-cover rounded-lg mt-1 border border-emerald-200"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
    </TranslationBoundary>
  );
};
