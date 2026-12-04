import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateHospitalDischargePayload } from '../src/utils/hospitalContract.js';
import {
  computePayloadHash,
  processHospitalDischargeEvent,
  sha256Hex,
  verifyHospitalCredential,
} from '../src/services/integration.service.js';
import { evaluateRecoveryMonitoring } from '../src/services/monitoring.service.js';
import { detectDischargeConflicts } from '../src/utils/conflictDetection.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleEventPath = path.resolve(__dirname, '../../docs/samples/sample-discharge-event.json');

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

/**
 * Lightweight in-memory Supabase query builder mock for deterministic integration & workflow tests
 * without requiring live network access to Supabase.
 */
function createMockSupabase() {
  const tables = {
    profiles: [],
    patients: [],
    hospital_integrations: [],
    hospital_patient_mappings: [],
    consent_records: [],
    integration_events: [],
    recovery_cases: [],
    documents: [],
    extractions: [],
    plans: [],
    reminders: [],
    recovery_check_ins: [],
    recovery_alerts: [],
    recovery_assessments: [],
    staff_actions: [],
  };

  function matchFilters(row, filters) {
    return filters.every((f) => {
      if (f.type === 'eq') return row[f.col] === f.val;
      if (f.type === 'neq') return row[f.col] !== f.val;
      if (f.type === 'ilike') {
        return String(row[f.col] || '').toLowerCase() === String(f.val || '').toLowerCase();
      }
      if (f.type === 'is') return row[f.col] === f.val;
      if (f.type === 'not_is') return row[f.col] !== f.val;
      if (f.type === 'in') return f.val.includes(row[f.col]);
      if (f.type === 'or') {
        const parts = f.expr.split(',');
        return parts.some((p) => {
          const [col, op, val] = p.split('.');
          if (op === 'eq') return String(row[col]) === String(val);
          return false;
        });
      }
      return true;
    });
  }

  function hydrateRelations(tableName, rows) {
    return rows.map((row) => {
      const copy = { ...row };
      if (tableName === 'recovery_cases') {
        copy.patients = tables.patients.find((p) => p.id === row.patient_id) || null;
      }
      if (tableName === 'recovery_alerts') {
        copy.patients = tables.patients.find((p) => p.id === row.patient_id) || null;
        copy.recovery_cases =
          tables.recovery_cases.find((c) => c.id === row.recovery_case_id) || null;
      }
      if (tableName === 'staff_actions') {
        copy.recovery_cases =
          tables.recovery_cases.find((c) => c.id === row.recovery_case_id) || null;
      }
      return copy;
    });
  }

  function makeBuilder(tableName) {
    const state = {
      op: 'select',
      filters: [],
      orders: [],
      limitVal: null,
      payload: null,
      onConflict: null,
      ignoreDuplicates: false,
      head: false,
    };

    const builder = {
      select(_cols, opts = {}) {
        if (opts.head) state.head = true;
        return builder;
      },
      insert(rows) {
        state.op = 'insert';
        state.payload = Array.isArray(rows) ? rows : [rows];
        return builder;
      },
      update(patch) {
        state.op = 'update';
        state.payload = patch;
        return builder;
      },
      upsert(rows, opts = {}) {
        state.op = 'upsert';
        state.payload = Array.isArray(rows) ? rows : [rows];
        state.onConflict = opts.onConflict || null;
        state.ignoreDuplicates = Boolean(opts.ignoreDuplicates);
        return builder;
      },
      delete() {
        state.op = 'delete';
        return builder;
      },
      eq(col, val) {
        state.filters.push({ type: 'eq', col, val });
        return builder;
      },
      neq(col, val) {
        state.filters.push({ type: 'neq', col, val });
        return builder;
      },
      ilike(col, val) {
        state.filters.push({ type: 'ilike', col, val });
        return builder;
      },
      is(col, val) {
        state.filters.push({ type: 'is', col, val });
        return builder;
      },
      not(col, op, val) {
        if (op === 'is') state.filters.push({ type: 'not_is', col, val });
        return builder;
      },
      in(col, val) {
        state.filters.push({ type: 'in', col, val });
        return builder;
      },
      or(expr) {
        state.filters.push({ type: 'or', expr });
        return builder;
      },
      order(col, { ascending = true } = {}) {
        state.orders.push({ col, ascending });
        return builder;
      },
      limit(n) {
        state.limitVal = n;
        return builder;
      },
      async maybeSingle() {
        const res = await exec();
        return { data: res.data?.[0] || null, error: res.error };
      },
      async single() {
        const res = await exec();
        return { data: res.data?.[0] || null, error: res.error };
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      },
    };

    async function exec() {
      const list = tables[tableName];
      const now = new Date().toISOString();

      if (state.op === 'insert') {
        const inserted = state.payload.map((item) => {
          const row = {
            id: item.id || randomUUID(),
            created_at: item.created_at || now,
            submitted_at: item.submitted_at || now,
            received_at: item.received_at || now,
            uploaded_at: item.uploaded_at || now,
            ...item,
          };
          list.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      if (state.op === 'upsert') {
        const conflictCols = state.onConflict ? state.onConflict.split(',').map((s) => s.trim()) : ['id'];
        const out = [];
        for (const item of state.payload) {
          const idx = list.findIndex((existing) =>
            conflictCols.every((c) => existing[c] === item[c])
          );
          if (idx >= 0) {
            if (!state.ignoreDuplicates) {
              list[idx] = { ...list[idx], ...item };
            }
            out.push(list[idx]);
          } else {
            const row = {
              id: item.id || randomUUID(),
              created_at: item.created_at || now,
              received_at: item.received_at || now,
              ...item,
            };
            list.push(row);
            out.push(row);
          }
        }
        return { data: out, error: null };
      }

      if (state.op === 'update') {
        const updated = [];
        for (let i = 0; i < list.length; i += 1) {
          if (matchFilters(list[i], state.filters)) {
            list[i] = { ...list[i], ...state.payload };
            updated.push(list[i]);
          }
        }
        return { data: updated, error: null };
      }

      if (state.op === 'delete') {
        const deleted = [];
        for (let i = list.length - 1; i >= 0; i -= 1) {
          if (matchFilters(list[i], state.filters)) {
            deleted.push(list[i]);
            list.splice(i, 1);
          }
        }
        return { data: deleted, error: null };
      }

      let rows = list.filter((r) => matchFilters(r, state.filters));
      for (const ord of state.orders.reverse()) {
        rows.sort((a, b) => {
          const av = a[ord.col];
          const bv = b[ord.col];
          if (av === bv) return 0;
          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;
          return ord.ascending ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
        });
      }
      if (state.head) {
        return { data: null, count: rows.length, error: null };
      }
      if (state.limitVal !== null) {
        rows = rows.slice(0, state.limitVal);
      }
      return { data: hydrateRelations(tableName, rows), error: null };
    }

    return builder;
  }

  return {
    tables,
    from: (tableName) => makeBuilder(tableName),
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        remove: async () => ({ error: null }),
      }),
    },
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
      },
    },
  };
}

test('sample discharge event matches hospital contract schema and invalid payloads are rejected', async () => {
  const sample = JSON.parse(await fs.readFile(sampleEventPath, 'utf8'));
  const valid = validateHospitalDischargePayload(sample);
  assert.equal(valid.success, true);

  const badType = validateHospitalDischargePayload({ ...sample, event_type: 'patient.admitted' });
  assert.equal(badType.success, false);

  const badEmail = validateHospitalDischargePayload({
    ...sample,
    patient: { ...sample.patient, email: 'not-an-email' },
  });
  assert.equal(badEmail.success, false);

  const missingSummary = validateHospitalDischargePayload({
    ...sample,
    discharge_summary: { text: '', document_url: null },
  });
  assert.equal(missingSummary.success, false);
});

test('verifyHospitalCredential enforces timing-safe secret and hospital context checks', async () => {
  process.env.HOSPITAL_INTEGRATION_SECRET = 'super-secret-hospital-key';
  process.env.HOSPITAL_INTEGRATION_ID = 'HOSP-001';

  const ok = await verifyHospitalCredential({
    headers: { 'x-hospital-secret': 'super-secret-hospital-key', 'x-hospital-id': 'HOSP-001' },
    hospitalId: 'HOSP-001',
    dbClient: null,
  });
  assert.equal(ok.authSource, 'environment');

  await assert.rejects(
    () =>
      verifyHospitalCredential({
        headers: {},
        hospitalId: 'HOSP-001',
        dbClient: null,
      }),
    (err) => err.statusCode === 401 && err.code === 'MISSING_INTEGRATION_CREDENTIAL'
  );

  await assert.rejects(
    () =>
      verifyHospitalCredential({
        headers: { 'x-hospital-secret': 'wrong-secret' },
        hospitalId: 'HOSP-001',
        dbClient: null,
      }),
    (err) => err.statusCode === 401 && err.code === 'INVALID_INTEGRATION_CREDENTIAL'
  );

  await assert.rejects(
    () =>
      verifyHospitalCredential({
        headers: { 'x-hospital-secret': 'super-secret-hospital-key', 'x-hospital-id': 'HOSP-999' },
        hospitalId: 'HOSP-001',
        dbClient: null,
      }),
    (err) => err.statusCode === 403 && err.code === 'HOSPITAL_CONTEXT_MISMATCH'
  );

  // Database api_key_hash support
  const dbMock = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              hospital_id: 'HOSP-002',
              is_active: true,
              api_key_hash: sha256Hex('db-secret-key'),
            },
          }),
        }),
      }),
    }),
  };

  const dbOk = await verifyHospitalCredential({
    headers: { authorization: 'Bearer db-secret-key' },
    hospitalId: 'HOSP-002',
    dbClient: dbMock,
  });
  assert.equal(dbOk.authSource, 'database');
});

test('deterministic rule-based monitoring engine scores red flags, pain spikes, and missed check-ins', () => {
  const now = new Date('2026-12-05T12:00:00Z');

  const stable = evaluateRecoveryMonitoring({
    checkIns: [
      {
        pain_level: 2,
        overall_feeling: 'better',
        medications_taken: true,
        symptoms: [],
        submitted_at: '2026-12-05T09:00:00Z',
      },
    ],
    caseStatus: 'active_monitoring',
    now,
  });
  assert.equal(stable.priorityLevel, 'low');
  assert.equal(stable.priorityScore, 0);
  assert.equal(stable.hasEmergencyRedFlag, false);

  const critical = evaluateRecoveryMonitoring({
    checkIns: [
      {
        pain_level: 8,
        overall_feeling: 'worse',
        medications_taken: false,
        symptoms: ['chest_pain'],
        submitted_at: '2026-12-05T10:00:00Z',
      },
      {
        pain_level: 3,
        overall_feeling: 'worse',
        medications_taken: true,
        symptoms: [],
        submitted_at: '2026-12-04T10:00:00Z',
      },
    ],
    caseStatus: 'active_monitoring',
    now,
  });
  assert.equal(critical.priorityLevel, 'critical');
  assert.equal(critical.priorityScore, 100);
  assert.equal(critical.hasEmergencyRedFlag, true);
  assert.ok(critical.alertsToCreate.some((a) => a.rule_code === 'RULE_RED_FLAG_CHEST_PAIN'));
  assert.ok(critical.alertsToCreate.some((a) => a.rule_code === 'RULE_CONSECUTIVE_WORSENING'));
  assert.ok(critical.alertsToCreate.some((a) => a.rule_code === 'RULE_MED_NONADHERENCE'));

  const missed = evaluateRecoveryMonitoring({
    checkIns: [
      {
        pain_level: 1,
        overall_feeling: 'same',
        medications_taken: true,
        symptoms: [],
        submitted_at: '2026-12-03T08:00:00Z',
      },
    ],
    caseStatus: 'active_monitoring',
    now,
  });
  assert.ok(missed.alertsToCreate.some((a) => a.rule_code === 'RULE_MISSED_CHECKIN_48H'));
  assert.ok(missed.priorityScore >= 30);
});

test('end-to-end hospital integration -> idempotency -> clinician approval -> patient check-in -> coordinator dashboard', async () => {
  process.env.SUPABASE_URL = 'https://bmvtficmadbdvaqxvtnk.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-placeholder';
  process.env.HOSPITAL_INTEGRATION_SECRET = 'integration-test-secret';
  process.env.HOSPITAL_INTEGRATION_ID = 'HOSP-001';
  delete process.env.GEMINI_API_KEY;

  const { supabaseAdmin } = await import('../src/config/supabase.js');
  const mockDb = createMockSupabase();

  // Stub supabaseAdmin methods for isolated E2E verification
  supabaseAdmin.from = mockDb.from;
  supabaseAdmin.storage = mockDb.storage;
  supabaseAdmin.auth = {
    admin: mockDb.auth.admin,
    getUser: async (token) => {
      const map = {
        'token-patient': { id: '11111111-1111-4111-8111-111111111111', email: 'ravi@example.test', user_metadata: { display_name: 'Ravi Kumar' } },
        'token-clinician': { id: '22222222-2222-4222-8222-222222222222', email: 'clinician@hospital.test', user_metadata: { display_name: 'Dr. Priya Nair' } },
        'token-coordinator': { id: '33333333-3333-4333-8333-333333333333', email: 'coordinator@hospital.test', user_metadata: { display_name: 'Coordinator' } },
      };
      const user = map[token];
      return user ? { data: { user }, error: null } : { data: { user: null }, error: new Error('Invalid') };
    },
  };

  const patientUid = '11111111-1111-4111-8111-111111111111';
  const clinicianUid = '22222222-2222-4222-8222-222222222222';
  const coordinatorUid = '33333333-3333-4333-8333-333333333333';

  mockDb.tables.profiles.push(
    { id: patientUid, display_name: 'Ravi Kumar', role: 'patient' },
    { id: clinicianUid, display_name: 'Dr. Priya Nair', role: 'clinician' },
    { id: coordinatorUid, display_name: 'Coordinator', role: 'coordinator' }
  );

  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const { server, baseUrl } = await startTestServer(app);
  const sample = JSON.parse(await fs.readFile(sampleEventPath, 'utf8'));

  try {
    // 1. Invalid credential rejected with 401
    const badCredRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hospital-secret': 'wrong' },
      body: JSON.stringify(sample),
    });
    assert.equal(badCredRes.status, 401);

    // 2. Invalid payload rejected with 400
    const badPayloadRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-secret': 'integration-test-secret',
      },
      body: JSON.stringify({ event_id: 'EVT-BAD' }),
    });
    assert.equal(badPayloadRes.status, 400);

    // 3. Ungranted consent rejected with 422
    const noConsentRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-secret': 'integration-test-secret',
      },
      body: JSON.stringify({
        ...sample,
        event_id: 'EVT-NO-CONSENT',
        consent: { status: 'denied', recorded_at: '2026-12-03T10:00:00Z' },
      }),
    });
    assert.equal(noConsentRes.status, 422);

    // 4. Valid discharge webhook creates patient, mapping, case, document, extraction, and immediately activates plan
    const firstRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-secret': 'integration-test-secret',
      },
      body: JSON.stringify(sample),
    });
    assert.equal(firstRes.status, 201);
    const firstBody = await firstRes.json();
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.event_id, 'EVT-001');
    assert.equal(firstBody.status, 'received');
    assert.equal(firstBody.case_status, 'active_monitoring');
    assert.equal(firstBody.extraction_status, 'confirmed');
    assert.ok(firstBody.patient_id);
    assert.ok(firstBody.recovery_case_id);
    assert.ok(firstBody.plan_id);

    // 5. Duplicate event_id with identical payload is handled idempotently (200)
    const dupRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-secret': 'integration-test-secret',
      },
      body: JSON.stringify(sample),
    });
    assert.equal(dupRes.status, 200);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.duplicate, true);
    assert.equal(dupBody.recovery_case_id, firstBody.recovery_case_id);
    assert.equal(mockDb.tables.recovery_cases.length, 1);

    // 6. Same event_id with modified payload returns 409 Conflict
    const conflictRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hospital-secret': 'integration-test-secret',
      },
      body: JSON.stringify({
        ...sample,
        encounter: { ...sample.encounter, diagnosis: 'Altered diagnosis' },
      }),
    });
    assert.equal(conflictRes.status, 409);

    // 7. Immediately after discharge, patient sees their active recovery plan without waiting for manual approval
    const immediatePlanRes = await fetch(`${baseUrl}/api/plans/active`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(immediatePlanRes.status, 200);
    const immediatePlan = await immediatePlanRes.json();
    assert.ok(immediatePlan.plan);
    assert.equal(immediatePlan.plan.origin, 'hospital_integration');

    const immediateDashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(immediateDashRes.status, 200);
    const immediateDash = await immediateDashRes.json();
    assert.equal(immediateDash.dashboardState, 'APPROVED');

    // 8. Patient role cannot access clinician portal (403)
    const forbiddenClinician = await fetch(`${baseUrl}/api/clinician/cases`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(forbiddenClinician.status, 403);

    // 9. Clinician can still inspect and update the case
    const detailRes = await fetch(
      `${baseUrl}/api/clinician/cases/${firstBody.recovery_case_id}`,
      { headers: { Authorization: 'Bearer token-clinician' } }
    );
    assert.equal(detailRes.status, 200);
    const detailBody = await detailRes.json();
    assert.ok(detailBody.sourceDocument.sourceText.includes('Ravi Kumar'));

    const approvedFields = detailBody.latestExtraction.extractedFields;
    approvedFields.medications[1].duration = '5 days';

    const approveRes = await fetch(
      `${baseUrl}/api/clinician/cases/${firstBody.recovery_case_id}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-clinician',
        },
        body: JSON.stringify({
          confirmedFields: approvedFields,
          clinicianNotes: 'Verified duration for Paracetamol.',
        }),
      }
    );
    assert.equal(approveRes.status, 200);
    const approveBody = await approveRes.json();
    assert.equal(approveBody.clinicianApproved, true);
    assert.equal(approveBody.caseStatus, 'active_monitoring');

    // 10. Patient now sees the clinician-approved plan (not self-attested yet)
    const postApprovalPlanRes = await fetch(`${baseUrl}/api/plans/active`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(postApprovalPlanRes.status, 200);
    const postApprovalPlan = await postApprovalPlanRes.json();
    assert.equal(postApprovalPlan.plan.clinicianApproved, true);
    assert.equal(postApprovalPlan.plan.patientAttested, false);

    // 11. Patient submits a daily check-in with a red-flag symptom -> deterministic alert triggered
    const checkInRes = await fetch(`${baseUrl}/api/recovery/check-ins`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-patient',
      },
      body: JSON.stringify({
        recoveryCaseId: firstBody.recovery_case_id,
        painLevel: 8,
        overallFeeling: 'worse',
        medicationsTaken: true,
        temperatureCelsius: 39.1,
        symptoms: ['wound_infection'],
        notes: 'Incision feels warm and painful.',
      }),
    });
    assert.equal(checkInRes.status, 201);
    const checkInBody = await checkInRes.json();
    assert.ok(checkInBody.assessment.priorityScore >= 70);
    assert.equal(checkInBody.assessment.priorityLevel, 'critical');
    assert.ok(checkInBody.assessment.newlyCreatedAlertsCount >= 2);

    // 12. Coordinator dashboard reflects real metrics, ranked case, alerts, and supports acknowledgement
    const coordRes = await fetch(`${baseUrl}/api/coordinator/dashboard`, {
      headers: { Authorization: 'Bearer token-coordinator' },
    });
    assert.equal(coordRes.status, 200);
    const coordBody = await coordRes.json();
    assert.equal(coordBody.metrics.totalEnrolledPatients, 1);
    assert.ok(coordBody.metrics.activeAlertsCount >= 2);
    assert.equal(coordBody.rankedCases[0].recoveryCaseId, firstBody.recovery_case_id);
    assert.ok(coordBody.rankedCases[0].aiTrendSummary);

    const firstAlertId = coordBody.alerts[0].alertId;
    const ackRes = await fetch(
      `${baseUrl}/api/coordinator/alerts/${firstAlertId}/acknowledge`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-coordinator',
        },
        body: JSON.stringify({ notes: 'Called patient and scheduled wound check.' }),
      }
    );
    assert.equal(ackRes.status, 200);
    const ackBody = await ackRes.json();
    assert.equal(ackBody.alert.status, 'acknowledged');

    // 13. Pre-migration schema compatibility: recovery_cases missing & plans without approval_status
    const originalFrom = supabaseAdmin.from;
    supabaseAdmin.from = (table) => {
      if (table === 'recovery_cases') {
        const missingErr = { code: '42P01', message: 'relation "public.recovery_cases" does not exist' };
        const missingBuilder = {
          select: () => missingBuilder,
          or: () => missingBuilder,
          eq: () => missingBuilder,
          order: () => missingBuilder,
          limit: () => missingBuilder,
          maybeSingle: async () => ({ data: null, error: missingErr }),
          then: (resolve) => Promise.resolve({ data: null, error: missingErr }).then(resolve),
        };
        return missingBuilder;
      }
      return originalFrom(table);
    };
    const fallbackDashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(fallbackDashRes.status, 200);
    const fallbackOverviewRes = await fetch(`${baseUrl}/api/recovery/overview`, {
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(fallbackOverviewRes.status, 200);

    // 14. Patient upload endpoint is removed (404)
    supabaseAdmin.from = originalFrom;
    const removedUploadRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: 'Bearer token-patient' },
    });
    assert.equal(removedUploadRes.status, 404);

    // 15. Conflicting patient/narrative data still flags conflicts for staff visibility while activating patient plan
    const conflictSample = {
      ...sample,
      event_id: 'EVT-CONFLICT-001',
      patient: {
        external_patient_id: 'PAT-002',
        name: 'Meera Nair',
        age: 54,
        email: 'meera.nair@example.test',
        phone: '9000000201',
      },
      encounter: {
        external_encounter_id: 'ENC-002',
        diagnosis: 'Hypertensive urgency with mild fluid overload (I16.0)',
        discharge_date: '2026-12-03',
      },
      medications: [
        { name: 'Amlodipine', strength: '5 mg', dose: '1 tablet', frequency: 'Once daily', duration: '30 days' },
      ],
      discharge_summary: {
        text: 'Patient is a 58-year-old male admitted for community-acquired pneumonia. Stepped down to oral Amoxicillin-Clavulanate and Metformin at discharge.',
        document_url: null,
      },
    };

    const conflictIngestRes = await fetch(`${baseUrl}/api/integrations/hospital/discharge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hospital-secret': 'integration-test-secret' },
      body: JSON.stringify(conflictSample),
    });
    assert.equal(conflictIngestRes.status, 201);
    const conflictIngestBody = await conflictIngestRes.json();
    assert.ok(conflictIngestBody.conflicts_detected >= 2);
    assert.equal(conflictIngestBody.case_status, 'active_monitoring');

    // 16. Hospital integration status endpoint reports connected status & counts
    const statusRes = await fetch(`${baseUrl}/api/integrations/hospital/status`, {
      headers: { Authorization: 'Bearer token-clinician' },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.metrics.totalEventsReceived, 3);
    assert.equal(statusBody.metrics.failedIntegrationEvents, 1);
    assert.equal(statusBody.metrics.approvedRecoveryPlans, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('detectDischargeConflicts catches age, name, diagnosis, and medication mismatches deterministically', () => {
  const conflicts = detectDischargeConflicts({
    patient: { external_patient_id: 'PAT-002', name: 'Meera Nair', age: 54 },
    encounter: { external_encounter_id: 'ENC-002', diagnosis: 'Hypertensive urgency (I16.0)' },
    medications: [{ name: 'Amlodipine', strength: '5 mg' }],
    dischargeSummaryText:
      '58-year-old male admitted for community-acquired pneumonia. Take Amoxicillin-Clavulanate and Metformin at discharge.',
  });
  assert.ok(conflicts.some((c) => c.field === 'age'));
  assert.ok(conflicts.some((c) => c.field === 'diagnosis'));
  assert.ok(conflicts.some((c) => c.field === 'medications'));
});
