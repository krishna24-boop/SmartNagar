import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areNearby,
  calculatePriority,
  descriptionsAreSimilar,
  makeWeatherData,
} from './priorityEngine';

test('priority score adds severity, weather, duplicates, pending time, and safety consistently', () => {
  const priority = calculatePriority({
    severity: 'turant',
    category: 'sadak',
    weatherRisk: 'flood',
    duplicateCount: 2,
    pendingHours: 120,
    publicSafetyImpact: true,
  });

  assert.deepEqual(
    {
      severity: priority.severityPoints,
      weather: priority.weatherPoints,
      duplicates: priority.duplicatePoints,
      pending: priority.pendingDaysPoints,
      safety: priority.publicSafetyPoints,
      total: priority.totalScore,
      level: priority.level,
    },
    { severity: 65, weather: 30, duplicates: 20, pending: 20, safety: 20, total: 155, level: 'turant' }
  );
});

test('duplicate matching requires nearby coordinates and meaningful shared description', () => {
  assert.equal(areNearby({ lat: 26.85, lng: 80.94 }, { lat: 26.851, lng: 80.941 }), true);
  assert.equal(areNearby({ lat: 26.85, lng: 80.94 }, { lat: 26.9, lng: 80.99 }), false);
  assert.equal(
    descriptionsAreSimilar('Deep pothole near the main road', 'A deep pothole on the main road'),
    true
  );
  assert.equal(
    descriptionsAreSimilar('Deep pothole near the main road', 'Garbage collection was missed today'),
    false
  );
});

test('weather risk metadata states whether the selection is manual or simulated', () => {
  assert.deepEqual(makeWeatherData('heavy_rain', 'simulated'), {
    risk: 'heavy_rain',
    source: 'simulated',
    label: 'भारी वर्षा जोखिम',
  });
});
