import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeComplaint,
  classifyComplaint,
  detectSeverity,
  generateHindiComplaint,
  type ComplaintCategory,
} from './complaintEngine';

test('classifies an English road complaint with confidence', () => {
  const result = classifyComplaint('A large pothole has damaged the main road.');

  assert.equal(result.category, 'road_pothole');
  assert.equal(result.status, 'classified');
  assert.ok(result.confidence > 0.5 && result.confidence <= 1);
});

test('classifies a Hindi sanitation complaint', () => {
  const result = classifyComplaint('सड़क किनारे कचरे का ढेर जमा है और सफाई नहीं हुई।');

  assert.equal(result.category, 'garbage_sanitation');
});

test('classifies a mixed-language drainage complaint', () => {
  const result = classifyComplaint('Drainage system blocked hai, सड़क पर पानी भर रहा है।');

  assert.equal(result.category, 'drainage_waterlogging');
});

test('classifies a Hindi electricity complaint', () => {
  const result = classifyComplaint('स्ट्रीट लाइट खराब है और बिजली का तार लटक रहा है।');

  assert.equal(result.category, 'electricity_streetlights');
});

test('returns unknown instead of guessing for unrelated text', () => {
  const result = classifyComplaint('Please renew my library card.');

  assert.equal(result.category, null);
  assert.equal(result.status, 'unknown');
  assert.equal(result.confidence, 0);
});

test('detects severity from category, risk and public impact', () => {
  assert.equal(detectSeverity('Exposed live wire near a school', 'electricity_streetlights').level, 'critical');
  assert.equal(detectSeverity('Blocked drain causing waterlogging on main road', 'drainage_waterlogging').level, 'high');
  assert.equal(detectSeverity('A small amount of garbage on the sidewalk', 'garbage_sanitation').level, 'low');
});

test('allows an explicit manual severity correction', () => {
  const result = detectSeverity('Live wire next to school', 'electricity_streetlights', 'medium');

  assert.equal(result.level, 'medium');
  assert.equal(result.manuallyOverridden, true);
});

test('generates Hindi title, description, department and action for all categories', () => {
  const categories: ComplaintCategory[] = [
    'road_pothole',
    'garbage_sanitation',
    'drainage_waterlogging',
    'electricity_streetlights',
  ];

  for (const category of categories) {
    const complaint = generateHindiComplaint(category);

    assert.ok(complaint.title.length > 0);
    assert.ok(complaint.hindiDescription.length > 0);
    assert.ok(complaint.departmentName.length > 0);
    assert.ok(complaint.suggestedAction.length > 0);
    assert.ok(complaint.hindiDraft.includes(complaint.hindiDescription));
  }

  assert.match(
    generateHindiComplaint('drainage_waterlogging').hindiDescription,
    /नाली जाम होने के कारण जलभराव/
  );
});

test('returns a reviewable generic draft for unknown complaints', () => {
  const analysis = analyzeComplaint('My library card is missing.');

  assert.equal(analysis.classification.category, null);
  assert.equal(analysis.complaint.departmentName, 'विभाग की पुष्टि आवश्यक');
});
