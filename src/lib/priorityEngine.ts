import type { DepartmentType, PriorityBreakdown, PriorityLevel, WeatherData, WeatherRisk } from '../types';

const severityPoints: Record<PriorityLevel, number> = {
  kam: 10,
  madhyam: 25,
  gambhir: 45,
  turant: 65,
};

const weatherLabels: Record<WeatherRisk, string> = {
  normal: 'सामान्य मौसम',
  light_rain: 'हल्की वर्षा',
  heavy_rain: 'भारी वर्षा जोखिम',
  flood: 'बाढ़ जोखिम',
};

export function makeWeatherData(
  risk: WeatherRisk,
  source: WeatherData['source'] = 'manual'
): WeatherData {
  return {
    risk,
    source,
    label: weatherLabels[risk],
  };
}

export interface PriorityInput {
  severity: PriorityLevel;
  category: DepartmentType;
  weatherRisk: WeatherRisk;
  duplicateCount: number;
  pendingHours: number;
  publicSafetyImpact: boolean;
}

export function calculatePriority(input: PriorityInput): PriorityBreakdown {
  const sevPoints = severityPoints[input.severity];
  const weatherWeight: Record<WeatherRisk, number> = {
    normal: 0,
    light_rain: 10,
    heavy_rain: 20,
    flood: 30,
  };
  const categoryWeatherMultiplier: Record<DepartmentType, number> = {
    sadak: 1,
    safai: 0.6,
    bijli: 0.8,
    jal: 1,
  };
  const weatherPoints = Math.round(
    weatherWeight[input.weatherRisk] * categoryWeatherMultiplier[input.category]
  );
  const duplicatePoints = Math.min(20, Math.max(0, Math.floor(input.duplicateCount)) * 10);
  const pendingDays = Math.max(0, Math.floor(input.pendingHours / 24));
  const pendingDaysPoints = Math.min(20, pendingDays * 5);
  const publicSafetyPoints = input.publicSafetyImpact ? 20 : 0;
  const totalScore =
    sevPoints + weatherPoints + duplicatePoints + pendingDaysPoints + publicSafetyPoints;
  const level: PriorityLevel =
    totalScore >= 85 ? 'turant' : totalScore >= 60 ? 'gambhir' : totalScore >= 35 ? 'madhyam' : 'kam';
  const reason = [
    `गंभीरता +${sevPoints}`,
    `मौसम जोखिम +${weatherPoints}`,
    `मिलती-जुलती शिकायतें +${duplicatePoints}`,
    `लंबित अवधि +${pendingDaysPoints}`,
    `सार्वजनिक सुरक्षा +${publicSafetyPoints}`,
  ].join(' · ');

  return {
    severityPoints: sevPoints,
    weatherPoints,
    duplicatePoints,
    pendingDaysPoints,
    publicSafetyPoints,
    totalScore,
    level,
    reason,
  };
}

const safetyKeywords = [
  /करंट|नंगा तार|खुला तार|विद्युत झटका|जानलेवा|दुर्घटना|घायल|बच्चों के लिए खतरा|संक्रामक|बीमारी|दूषित/u,
  /\blive wire\b|\belectrocution\b|\binjur(?:y|ed)\b|\baccident\b|\bchildren at risk\b|\bunsafe\b|\bdisease\b|\bcontaminat(?:ed|ion)\b/i,
];

export function hasPublicSafetyImpact(description: string): boolean {
  return safetyKeywords.some((pattern) => pattern.test(description));
}

const stopWords = new Set([
  'the', 'and', 'near', 'there', 'with', 'from', 'have', 'this', 'that', 'area', 'please',
  'हमारे', 'हमारा', 'क्षेत्र', 'कृपया', 'समस्या', 'हो', 'रहा', 'रही', 'है', 'के', 'की', 'का',
  'में', 'पर', 'से', 'और', 'पास',
]);

function descriptionTokens(value: string): Set<string> {
  return new Set(
    value
      .toLocaleLowerCase()
      .match(/[\p{L}\p{N}]{2,}/gu)
      ?.filter((token) => !stopWords.has(token)) || []
  );
}

export function descriptionsAreSimilar(first: string, second: string): boolean {
  const firstTokens = descriptionTokens(first);
  const secondTokens = descriptionTokens(second);
  if (!firstTokens.size || !secondTokens.size) return false;
  const intersectionSize = [...firstTokens].filter((token) => secondTokens.has(token)).length;
  const unionSize = new Set([...firstTokens, ...secondTokens]).size;
  return intersectionSize >= 2 && intersectionSize / unionSize >= 0.3;
}

export function areNearby(
  first: { lat: number; lng: number },
  second: { lat: number; lng: number },
  radiusMeters = 500
): boolean {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const deltaLat = toRadians(second.lat - first.lat);
  const deltaLng = toRadians(second.lng - first.lng);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(first.lat)) *
      Math.cos(toRadians(second.lat)) *
      Math.sin(deltaLng / 2) ** 2;
  const distanceMeters = 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  return distanceMeters <= radiusMeters;
}
