import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  detectFileSignature,
  isValidUuid,
  sanitizeDisplayFilename,
} from '../src/utils/validation.js';
import { normalizeExtractionOutput } from '../src/utils/extractionSchema.js';
import {
  buildRemindersFromConfirmedPlan,
  validateConfirmedFields,
} from '../src/services/plan.service.js';
import { validateCreateReminderInput } from '../src/services/reminder.service.js';
import { detectEmergencyIntent } from '../src/services/chatbot.service.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('validation helpers detect valid PDF/JPEG/PNG signatures and reject spoofed files', () => {
  assert.deepEqual(detectFileSignature(Buffer.from('%PDF-1.4 sample')), {
    mimeType: 'application/pdf',
    extension: '.pdf',
  });
  assert.deepEqual(detectFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), {
    mimeType: 'image/jpeg',
    extension: '.jpg',
  });
  assert.deepEqual(
    detectFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    {
      mimeType: 'image/png',
      extension: '.png',
    }
  );
  assert.equal(detectFileSignature(Buffer.from('plain text masquerading as pdf')), null);
  assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(sanitizeDisplayFilename('../../evil\x00/summary.pdf'), 'summary.pdf');
});

test('normalizeExtractionOutput flags missing medication dose or duration instead of guessing', () => {
  const result = normalizeExtractionOutput({
    warnings: [],
    extractedFields: {
      patientSummary: {
        dischargeDate: '2026-12-01',
        departmentOrClinician: 'General Medicine',
        plainLanguageOverview: 'Discharged stable.',
      },
      medications: [
        {
          name: 'Metformin',
          strength: '500 mg',
          dose: '1 tablet',
          frequency: 'Once daily',
          duration: null,
          sourceText: 'Tab Metformin 500mg daily',
          plainExplanation: 'Take 1 tablet daily.',
          needsReview: false,
          uncertaintyReason: null,
        },
      ],
      followUps: [],
      instructions: {
        diet: { sourceText: null, plainExplanation: null },
        activity: { sourceText: null, plainExplanation: null },
        woundCare: { sourceText: null, plainExplanation: null },
        precautions: [],
        emergencyContacts: [],
      },
    },
  });

  assert.equal(result.extractedFields.medications[0].duration, null);
  assert.equal(result.extractedFields.medications[0].needsReview, true);
  assert.ok(result.warnings.some((w) => w.includes('Metformin')));
});

test('plan validation normalizes blanks and builds reminders only from confirmed fields', () => {
  const confirmed = validateConfirmedFields({
    patientSummary: {
      dischargeDate: '2026-12-01',
      departmentOrClinician: '   ',
      plainLanguageOverview: 'Follow instructions.',
    },
    medications: [
      {
        id: 'med-1',
        name: 'Amoxicillin',
        strength: '500 mg',
        dose: '1 capsule',
        frequency: 'Every 8 hours',
        duration: '7 days',
        sourceText: 'Cap Amoxicillin 500mg TID',
        plainExplanation: 'Take 1 capsule every 8 hours.',
        needsReview: true,
        uncertaintyReason: 'Check duration',
      },
    ],
    followUps: [
      {
        id: 'fu-1',
        specialtyOrDoctor: 'Primary Care Clinic',
        date: '2026-12-10',
        time: '10:00 AM',
        location: 'Wing B',
        sourceText: 'PCP Dec 10',
        needsReview: true,
      },
    ],
    instructions: {
      diet: { sourceText: '', plainExplanation: '' },
      activity: { sourceText: null, plainExplanation: null },
      woundCare: { sourceText: null, plainExplanation: null },
      precautions: [],
      emergencyContacts: [],
    },
  });

  assert.equal(confirmed.patientSummary.departmentOrClinician, null);
  assert.equal(confirmed.instructions.diet.sourceText, null);
  assert.equal(confirmed.medications[0].needsReview, false);

  const reminders = buildRemindersFromConfirmedPlan({
    uid: 'user-1',
    planId: '550e8400-e29b-41d4-a716-446655440000',
    confirmedFields: confirmed,
  });

  assert.equal(reminders.length, 2);
  assert.deepEqual(
    reminders.map((r) => r.type),
    ['medication', 'appointment']
  );
});

test('reminder validation rejects unsupported types and emergency intent escalates urgent symptoms', () => {
  const valid = validateCreateReminderInput({
    planId: '550e8400-e29b-41d4-a716-446655440000',
    title: 'Amoxicillin 500 mg',
    type: 'medication',
    dueAt: '2026-12-03T14:00:00.000Z',
  });
  assert.equal(valid.type, 'medication');

  assert.throws(
    () =>
      validateCreateReminderInput({
        planId: '550e8400-e29b-41d4-a716-446655440000',
        title: 'Test',
        type: 'unknown',
        dueAt: '2026-12-03T14:00:00.000Z',
      }),
    /medication, appointment, or care/
  );

  assert.equal(detectEmergencyIntent('I have severe chest pain and cannot breathe'), true);
  assert.equal(detectEmergencyIntent('When should I take my Amoxicillin?'), false);
});

test('Express routes enforce authentication and return structured JSON errors', async () => {
  process.env.SUPABASE_URL = 'https://bmvtficmadbdvaqxvtnk.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-placeholder';

  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const { server, baseUrl } = await startTestServer(app);

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.ok, true);

    const protectedPaths = [
      ['GET', '/api/auth/me'],
      ['GET', '/api/documents'],
      ['GET', '/api/recovery/overview'],
      ['GET', '/api/plans/active'],
      ['GET', '/api/dashboard'],
      ['GET', '/api/reminders'],
      ['POST', '/api/chat'],
      ['GET', '/api/integrations/hospital/status'],
    ];

    for (const [method, route] of protectedPaths) {
      const res = await fetch(`${baseUrl}${route}`, { method });
      assert.equal(res.status, 401, `${method} ${route} should require auth`);
      const body = await res.json();
      assert.equal(body.error.code, 'UNAUTHORIZED');
    }

    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundBody = await notFoundRes.json();
    assert.equal(notFoundBody.error.code, 'NOT_FOUND');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
