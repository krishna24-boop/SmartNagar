import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  closeDatabase,
  findComplaintById,
  findUserByCredentials,
  getComplaintAnalytics,
  initializeDatabase,
  listComplaints,
  saveComplaintUpdate,
} from '../../db';

test('SQLite users and complaints persist after closing and reopening the database', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'nagarvani-sqlite-'));
  const databasePath = path.join(directory, 'test.sqlite');
  const user = {
    id: 'citizen-test',
    name: 'Test Citizen',
    emailOrMobile: 'citizen@example.test',
    passwordHash: 'secret',
    role: 'nagrik',
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const complaint = {
    id: 'complaint-test',
    trackingId: 'NN-TEST-1',
    citizenId: user.id,
    citizenName: user.name,
    citizenContact: user.emailOrMobile,
    title: 'Road pothole',
    description: 'Deep pothole by the market entrance',
    hindiDraft: 'सड़क पर गड्ढा है।',
    category: 'sadak' as const,
    photoUrl: 'data:image/png;base64,AA==',
    location: { lat: 26.85, lng: 80.94, address: 'Market entrance' },
    aiAnalysis: {
      problemIdentified: 'Road pothole',
      detectedSeverity: 'gambhir' as const,
      detectedCategory: 'sadak' as const,
      severityReason: 'Test',
      aiEstimatedDays: 2,
      aiEtaText: '2 days',
    },
    priority: {
      severityPoints: 45,
      weatherPoints: 0,
      duplicatePoints: 0,
      pendingDaysPoints: 0,
      publicSafetyPoints: 0,
      totalScore: 45,
      level: 'madhyam' as const,
      reason: 'Test factors',
    },
    weather: { risk: 'normal' as const, source: 'manual' as const, label: 'सामान्य मौसम' },
    status: 'darj' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    isLate: false,
    slaHours: 48,
    hoursElapsed: 0,
  };

  try {
    await initializeDatabase([user], [complaint], databasePath);
    const updatedComplaint = {
      ...complaint,
      status: 'kaam_chalu' as const,
      updatedAt: '2026-01-02T00:00:00.000Z',
      departmentNote: 'Repair crew assigned',
    };
    saveComplaintUpdate(updatedComplaint, {
      actorId: 'department-test',
      status: 'kaam_chalu',
      note: 'Repair crew assigned',
      createdAt: updatedComplaint.updatedAt,
    });
    closeDatabase();

    await initializeDatabase([user], [complaint], databasePath);
    assert.equal(findUserByCredentials<typeof user>(user.emailOrMobile, 'secret')?.id, user.id);
    assert.equal(findComplaintById<typeof complaint>(complaint.id)?.status, 'kaam_chalu');
    assert.equal(listComplaints<typeof complaint>({ category: 'sadak' }).length, 1);
    const analytics = getComplaintAnalytics();
    assert.equal(analytics.totalComplaints, 1);
    assert.equal(analytics.departmentStats.find((department) => department.department === 'sadak')?.inProgress, 1);
  } finally {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
  }
});
