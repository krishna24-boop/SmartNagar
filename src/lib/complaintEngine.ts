import type { DepartmentType, PriorityLevel } from '../types';

export type ComplaintCategory =
  | 'road_pothole'
  | 'garbage_sanitation'
  | 'drainage_waterlogging'
  | 'electricity_streetlights';

export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical';
export type ClassificationStatus = 'classified' | 'unknown' | 'ambiguous';

interface KeywordRule {
  keyword: string;
  weight: number;
}

export interface ComplaintClassification {
  category: ComplaintCategory | null;
  status: ClassificationStatus;
  confidence: number;
  matchedKeywords: string[];
  categoryScores: Record<ComplaintCategory, number>;
}

export interface SeverityAssessment {
  level: SeverityLevel;
  score: number;
  reason: string;
  signals: string[];
  manuallyOverridden: boolean;
}

export interface HindiComplaint {
  title: string;
  hindiDescription: string;
  departmentName: string;
  suggestedAction: string;
  hindiDraft: string;
}

export interface ComplaintAnalysis {
  classification: ComplaintClassification;
  severity: SeverityAssessment;
  complaint: HindiComplaint;
}

const categoryRules: Record<ComplaintCategory, KeywordRule[]> = {
  road_pothole: [
    { keyword: 'pothole', weight: 2 },
    { keyword: 'road', weight: 1 },
    { keyword: 'footpath', weight: 1.5 },
    { keyword: 'pavement', weight: 1.5 },
    { keyword: 'highway', weight: 1 },
    { keyword: 'gaddha', weight: 2 },
    { keyword: 'khadda', weight: 2 },
    { keyword: 'सड़क', weight: 1.5 },
    { keyword: 'सड़क', weight: 1.5 },
    { keyword: 'गड्ढ', weight: 2 },
    { keyword: 'फुटपाथ', weight: 1.5 },
    { keyword: 'राजमार्ग', weight: 1 },
  ],
  garbage_sanitation: [
    { keyword: 'garbage', weight: 2 },
    { keyword: 'trash', weight: 1.5 },
    { keyword: 'litter', weight: 1.5 },
    { keyword: 'dustbin', weight: 1.5 },
    { keyword: 'sanitation', weight: 1.5 },
    { keyword: 'waste', weight: 1 },
    { keyword: 'kachra', weight: 2 },
    { keyword: 'kooda', weight: 2 },
    { keyword: 'कचरा', weight: 2 },
    { keyword: 'कचरे', weight: 2 },
    { keyword: 'कूड़ा', weight: 2 },
    { keyword: 'कूड़', weight: 2 },
    { keyword: 'गंदगी', weight: 1.5 },
    { keyword: 'सफाई', weight: 1 },
    { keyword: 'कूड़ेदान', weight: 1.5 },
  ],
  drainage_waterlogging: [
    { keyword: 'drainage', weight: 2 },
    { keyword: 'drain', weight: 1.5 },
    { keyword: 'waterlogging', weight: 2 },
    { keyword: 'water logging', weight: 2 },
    { keyword: 'sewer', weight: 2 },
    { keyword: 'sewage', weight: 2 },
    { keyword: 'flooding', weight: 1.5 },
    { keyword: 'flood', weight: 1.5 },
    { keyword: 'blocked drain', weight: 2.5 },
    { keyword: 'nali', weight: 2 },
    { keyword: 'naali', weight: 2 },
    { keyword: 'nala', weight: 2 },
    { keyword: 'naala', weight: 2 },
    { keyword: 'jalbharav', weight: 2 },
    { keyword: 'नाली', weight: 2 },
    { keyword: 'नाला', weight: 2 },
    { keyword: 'नाल', weight: 1.5 },
    { keyword: 'सीवर', weight: 2 },
    { keyword: 'जलभराव', weight: 2 },
    { keyword: 'जल भराव', weight: 2 },
    { keyword: 'पानी भर', weight: 1.5 },
    { keyword: 'जल निकासी', weight: 1.5 },
  ],
  electricity_streetlights: [
    { keyword: 'electricity', weight: 2 },
    { keyword: 'electric', weight: 1.5 },
    { keyword: 'streetlight', weight: 2 },
    { keyword: 'street light', weight: 2 },
    { keyword: 'street lamp', weight: 2 },
    { keyword: 'power line', weight: 2 },
    { keyword: 'transformer', weight: 1.5 },
    { keyword: 'wire', weight: 1.5 },
    { keyword: 'bijli', weight: 2 },
    { keyword: 'बिजली', weight: 2 },
    { keyword: 'विद्युत', weight: 2 },
    { keyword: 'तार', weight: 1.5 },
    { keyword: 'स्ट्रीटलाइट', weight: 2 },
    { keyword: 'स्ट्रीट लाइट', weight: 2 },
    { keyword: 'बत्ती', weight: 1.5 },
    { keyword: 'ट्रांसफॉर्मर', weight: 1.5 },
  ],
};

const departmentByCategory: Record<ComplaintCategory, DepartmentType> = {
  road_pothole: 'sadak',
  garbage_sanitation: 'safai',
  drainage_waterlogging: 'jal',
  electricity_streetlights: 'bijli',
};

const categoryByDepartment: Record<DepartmentType, ComplaintCategory> = {
  sadak: 'road_pothole',
  safai: 'garbage_sanitation',
  jal: 'drainage_waterlogging',
  bijli: 'electricity_streetlights',
};

const priorityBySeverity: Record<SeverityLevel, PriorityLevel> = {
  low: 'kam',
  medium: 'madhyam',
  high: 'gambhir',
  critical: 'turant',
};

const categoryTemplates: Record<ComplaintCategory, Omit<HindiComplaint, 'hindiDraft'>> = {
  road_pothole: {
    title: 'सड़क पर गड्ढे या क्षति की शिकायत',
    hindiDescription: 'हमारे क्षेत्र में सड़क पर गड्ढे या क्षति के कारण आवागमन में परेशानी हो रही है। कृपया जल्द से जल्द मरम्मत सुनिश्चित करें।',
    departmentName: 'सड़क एवं लोक निर्माण विभाग (PWD)',
    suggestedAction: 'स्थल का निरीक्षण कर गड्ढों की मरम्मत और सड़क की सुरक्षित आवाजाही सुनिश्चित करें।',
  },
  garbage_sanitation: {
    title: 'कचरा और सफाई व्यवस्था की शिकायत',
    hindiDescription: 'हमारे क्षेत्र में कचरा जमा होने से गंदगी और अस्वच्छता फैल रही है। कृपया जल्द से जल्द कचरा उठवाकर सफाई सुनिश्चित करें।',
    departmentName: 'स्वच्छता एवं ठोस अपशिष्ट विभाग',
    suggestedAction: 'जमा कचरा उठवाएँ, स्थान की सफाई करें और नियमित कचरा संग्रह सुनिश्चित करें।',
  },
  drainage_waterlogging: {
    title: 'नाली जाम और जलभराव की शिकायत',
    hindiDescription: 'हमारे क्षेत्र में नाली जाम होने के कारण जलभराव की समस्या उत्पन्न हो रही है। कृपया जल्द से जल्द सफाई एवं उचित कार्रवाई सुनिश्चित करें।',
    departmentName: 'जल निकासी एवं जल संस्थान विभाग',
    suggestedAction: 'नाली की रुकावट हटाकर सफाई करें और जल निकासी बहाल करें।',
  },
  electricity_streetlights: {
    title: 'बिजली या स्ट्रीटलाइट की शिकायत',
    hindiDescription: 'हमारे क्षेत्र में बिजली के तार या स्ट्रीटलाइट से जुड़ी समस्या के कारण असुविधा और सुरक्षा का जोखिम है। कृपया जल्द जाँच कर आवश्यक मरम्मत करें।',
    departmentName: 'विद्युत एवं मार्ग प्रकाश विभाग',
    suggestedAction: 'तारों और स्ट्रीटलाइट का सुरक्षा निरीक्षण कर खराबी की मरम्मत करें।',
  },
};

const unknownTemplate: Omit<HindiComplaint, 'hindiDraft'> = {
  title: 'नागरिक समस्या की शिकायत',
  hindiDescription: 'दिए गए विवरण से समस्या का विभाग स्पष्ट नहीं हो पाया है। कृपया समस्या का प्रकार और स्थान जाँचकर सही विभाग चुनें।',
  departmentName: 'विभाग की पुष्टि आवश्यक',
  suggestedAction: 'शिकायत का विवरण जाँचें और सही विभाग तथा आवश्यक कार्रवाई की पुष्टि करें।',
};

const criticalRiskKeywords = [
  'live wire', 'exposed wire', 'open wire', 'electric shock', 'electrocution', 'spark',
  'करंट', 'खुला तार', 'नंगा तार', 'चिंगारी', 'बिजली का झटका',
  'deep pothole', 'गहरा गड्ढा', 'accident', 'दुर्घटना', 'open manhole', 'खुला मैनहोल',
  'main road flooded', 'मुख्य सड़क पर बाढ़', 'fire', 'आग', 'contaminated drinking water', 'दूषित पेयजल',
];

const highImpactKeywords = [
  'overflow', 'overflowing', 'sewage', 'waterlogging', 'water logging', 'major blockage',
  'large pile', 'large dump', 'heavy traffic', 'school', 'hospital', 'market', 'main road',
  'ओवरफ्लो', 'जलभराव', 'मुख्य सड़क', 'स्कूल', 'अस्पताल', 'बाजार', 'बाज़ार', 'भारी यातायात',
];

const publicImpactKeywords = [
  'school', 'hospital', 'market', 'main road', 'bus stop', 'heavy traffic', 'public place',
  'स्कूल', 'अस्पताल', 'बाजार', 'बाज़ार', 'मुख्य सड़क', 'बस स्टैंड', 'यातायात', 'सार्वजनिक स्थान',
];

const minorKeywords = ['small', 'minor', 'slight', 'छोटा', 'छोटी', 'हल्का', 'मामूली'];

function normalizeText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function containsKeyword(text: string, keyword: string): boolean {
  if (/[\u0900-\u097f]/u.test(keyword)) {
    return text.includes(keyword);
  }

  const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escapedKeyword}(?=$|[^a-z0-9])`, 'i').test(text);
}

function matchingKeywords(text: string, keywords: string[]): string[] {
  return keywords.filter((keyword) => containsKeyword(text, keyword));
}

export function classifyComplaint(description: string): ComplaintClassification {
  const normalized = normalizeText(description);
  const categories = Object.keys(categoryRules) as ComplaintCategory[];
  const categoryScores = Object.fromEntries(
    categories.map((category) => [
      category,
      categoryRules[category]
        .filter(({ keyword }) => containsKeyword(normalized, keyword))
        .reduce((score, rule) => score + rule.weight, 0),
    ])
  ) as Record<ComplaintCategory, number>;

  const sortedCategories = categories.sort((left, right) => categoryScores[right] - categoryScores[left]);
  const bestCategory = sortedCategories[0];
  const bestScore = categoryScores[bestCategory];
  const secondScore = categoryScores[sortedCategories[1]];

  if (bestScore === 0) {
    return {
      category: null,
      status: 'unknown',
      confidence: 0,
      matchedKeywords: [],
      categoryScores,
    };
  }

  if (bestScore === secondScore) {
    return {
      category: null,
      status: 'ambiguous',
      confidence: 0.5,
      matchedKeywords: categories.flatMap((category) =>
        categoryScores[category] === bestScore
          ? matchingKeywords(normalized, categoryRules[category].map((rule) => rule.keyword))
          : []
      ),
      categoryScores,
    };
  }

  const confidence = Math.min(0.98, 0.55 + bestScore * 0.08 + (bestScore - secondScore) * 0.07);
  return {
    category: bestCategory,
    status: 'classified',
    confidence: Math.round(confidence * 100) / 100,
    matchedKeywords: matchingKeywords(normalized, categoryRules[bestCategory].map((rule) => rule.keyword)),
    categoryScores,
  };
}

export function departmentTypeForCategory(category: ComplaintCategory | null): DepartmentType | null {
  return category ? departmentByCategory[category] : null;
}

export function complaintCategoryForDepartmentType(department: DepartmentType): ComplaintCategory {
  return categoryByDepartment[department];
}

export function priorityLevelForSeverity(severity: SeverityLevel): PriorityLevel {
  return priorityBySeverity[severity];
}

export function detectSeverity(
  description: string,
  category: ComplaintCategory | null,
  manualOverride?: SeverityLevel
): SeverityAssessment {
  if (manualOverride) {
    return {
      level: manualOverride,
      score: 0,
      reason: `नागरिक द्वारा गंभीरता को ${manualOverride.toUpperCase()} में संशोधित किया गया।`,
      signals: ['manual_override'],
      manuallyOverridden: true,
    };
  }

  const normalized = normalizeText(description);
  const signals: string[] = [];
  let score = category === 'electricity_streetlights' ? 2 : category ? 1 : 0;

  const criticalMatches = matchingKeywords(normalized, criticalRiskKeywords);
  if (criticalMatches.length > 0) {
    score += 5;
    signals.push(...criticalMatches);
  }

  const highImpactMatches = matchingKeywords(normalized, highImpactKeywords);
  if (highImpactMatches.length > 0) {
    score += 2;
    signals.push(...highImpactMatches);
  }

  const publicImpactMatches = matchingKeywords(normalized, publicImpactKeywords);
  if (publicImpactMatches.length > 0) {
    score += 1;
    signals.push(...publicImpactMatches);
  }

  if (
    category === 'electricity_streetlights' &&
    matchingKeywords(normalized, ['wire', 'power line', 'तार', 'करंट', 'transformer']).length > 0
  ) {
    score += 2;
    signals.push('electrical_hazard');
  }

  if (matchingKeywords(normalized, minorKeywords).length > 0 && criticalMatches.length === 0) {
    score = Math.max(0, score - 1);
    signals.push('minor_issue');
  }

  const level: SeverityLevel = score >= 6 ? 'critical' : score >= 3 ? 'high' : score >= 1 ? 'medium' : 'low';
  const reasonByLevel: Record<SeverityLevel, string> = {
    low: 'विवरण में कम सार्वजनिक प्रभाव वाली समस्या के संकेत मिले हैं।',
    medium: 'विवरण में सामान्य सार्वजनिक असुविधा के संकेत मिले हैं।',
    high: 'विवरण में अधिक सार्वजनिक प्रभाव या सुरक्षा जोखिम के संकेत मिले हैं।',
    critical: 'विवरण में तत्काल सुरक्षा जोखिम के संकेत मिले हैं; विभागीय पुष्टि के साथ शीघ्र कार्रवाई आवश्यक है।',
  };

  return {
    level,
    score,
    reason: reasonByLevel[level],
    signals: [...new Set(signals)],
    manuallyOverridden: false,
  };
}

export function generateHindiComplaint(category: ComplaintCategory | null): HindiComplaint {
  const template = category ? categoryTemplates[category] : unknownTemplate;
  return {
    ...template,
    hindiDraft: `सेवा में,\n${template.departmentName}।\n\nविषय: ${template.title}।\n\n${template.hindiDescription}\n\nसुझाई गई कार्रवाई: ${template.suggestedAction}\n\nकृपया स्थल का निरीक्षण कर आवश्यक कार्रवाई सुनिश्चित करें।`,
  };
}

export function analyzeComplaint(description: string, manualOverride?: SeverityLevel): ComplaintAnalysis {
  const classification = classifyComplaint(description);
  const severity = detectSeverity(description, classification.category, manualOverride);
  const complaint = generateHindiComplaint(classification.category);

  return { classification, severity, complaint };
}
