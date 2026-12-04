const STOP_WORDS = new Set([
  'with',
  'mild',
  'moderate',
  'severe',
  'acute',
  'chronic',
  'post',
  'recovery',
  'history',
  'status',
  'unspecified',
  'and',
  'the',
  'for',
  'from',
  'into',
  'patient',
  'discharge',
  'summary',
  'condition',
]);

function normalizeTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\([a-z0-9.]+\)/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function extractAgesFromText(text) {
  const ages = [];
  if (!text) return ages;

  const patterns = [
    /\b(\d{1,3})\s*[- ]?(?:year|yr)s?[- ]?old\b/gi,
    /\((\d{1,3})\s*[MF]\)/g,
    /\bage[:\s]+(\d{1,3})\b/gi,
  ];

  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(text)) !== null) {
      const ageNum = Number(match[1]);
      if (Number.isInteger(ageNum) && ageNum >= 0 && ageNum <= 130) {
        ages.push({ age: ageNum, snippet: match[0] });
      }
    }
  }
  return ages;
}

function extractNarrativePatientName(text) {
  if (!text) return null;
  const match = /\bPatient\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s*(?:\(|,|\bdiagnosed\b|\brecovered\b|\bdischarged\b)/m.exec(
    text
  );
  return match ? match[1].trim() : null;
}

function extractAdmittedDiagnosisSnippet(text) {
  if (!text) return null;
  const patterns = [
    /admitted(?:\s+to[^.]{0,60})?\s+for\s+([^.]{4,140})\./i,
    /primary\s+diagnosis[:\s]+([^.\n]{4,140})/i,
  ];
  for (const regex of patterns) {
    const m = regex.exec(text);
    if (m && m[1]) return m[1].trim();
  }
  return null;
}

const KNOWN_DISCHARGE_MED_NAMES = [
  'amoxicillin-clavulanate',
  'amoxicillin',
  'metformin',
  'amlodipine',
  'cefuroxime',
  'paracetamol',
  'acetaminophen',
  'pantoprazole',
  'azithromycin',
  'ceftriaxone',
  'insulin',
  'atorvastatin',
  'aspirin',
  'clopidogrel',
  'furosemide',
  'losartan',
  'lisinopril',
  'ibuprofen',
  'prednisone',
  'omeprazole',
];

function extractExplicitDischargeMedMentions(text) {
  if (!text) return [];
  const lowered = text.toLowerCase();
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const dischargeSentences = sentences.filter((s) =>
    /discharge|stepped down|take\b|home\b|resume|continu|medication/i.test(s)
  );
  const scopeText = dischargeSentences.join(' ').toLowerCase() || lowered;

  return KNOWN_DISCHARGE_MED_NAMES.filter((med) => {
    const regex = new RegExp(`\\b${med}\\b`, 'i');
    return regex.test(scopeText);
  });
}

/**
 * Deterministically detects data conflicts between the HMS patient/encounter/prescription header
 * and the discharge summary narrative + Gemini narrative observations.
 * Never resolves conflicts automatically or lets AI pick which record wins.
 */
export function detectDischargeConflicts({
  patient,
  encounter,
  medications = [],
  dischargeSummaryText = '',
  narrativeClaims = null,
}) {
  const conflicts = [];
  const seenKeys = new Set();

  function addConflict(item) {
    const key = `${item.field}::${item.hospitalRecordValue}::${item.dischargeDocumentValue}`.toLowerCase();
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    conflicts.push({
      id: `conflict-${conflicts.length + 1}`,
      resolved: false,
      resolutionChoice: null,
      resolutionNote: null,
      resolvedBy: null,
      resolvedAt: null,
      ...item,
    });
  }

  const headerSource = `HMS Patient Record (${patient?.external_patient_id || 'Unknown ID'} / ${patient?.name || 'Unknown'})`;
  const encounterSource = `HMS Encounter Record (${encounter?.external_encounter_id || 'Unknown Encounter'})`;
  const narrativeSource = 'HMS Discharge Summary Narrative';

  // 1. Age conflict detection (deterministic regex + Gemini narrative age)
  const narrativeAges = extractAgesFromText(dischargeSummaryText);
  if (
    narrativeClaims?.statedAge !== null &&
    narrativeClaims?.statedAge !== undefined &&
    !narrativeAges.some((a) => a.age === Number(narrativeClaims.statedAge))
  ) {
    narrativeAges.push({
      age: Number(narrativeClaims.statedAge),
      snippet: `${narrativeClaims.statedAge} years (extracted from narrative)`,
    });
  }

  if (patient?.age !== null && patient?.age !== undefined) {
    for (const found of narrativeAges) {
      if (Number(found.age) !== Number(patient.age)) {
        addConflict({
          field: 'age',
          severity: 'critical',
          title: 'Patient age mismatch between HMS header and discharge narrative',
          hospitalRecordValue: `${patient.age} years`,
          hospitalRecordSource: headerSource,
          dischargeDocumentValue: found.snippet,
          dischargeDocumentSource: narrativeSource,
          explanation: `HMS patient record states age ${patient.age}, whereas the discharge summary narrative references "${found.snippet}". Clinician must verify patient identity before approving.`,
        });
      }
    }
  }

  // 2. Patient name conflict detection
  const narrativeName =
    narrativeClaims?.statedPatientName || extractNarrativePatientName(dischargeSummaryText);
  if (
    narrativeName &&
    patient?.name &&
    narrativeName.toLowerCase() !== patient.name.trim().toLowerCase()
  ) {
    addConflict({
      field: 'patient_name',
      severity: 'critical',
      title: 'Patient name mismatch between HMS header and discharge narrative',
      hospitalRecordValue: patient.name,
      hospitalRecordSource: headerSource,
      dischargeDocumentValue: narrativeName,
      dischargeDocumentSource: narrativeSource,
      explanation: `HMS patient header names "${patient.name}", whereas the discharge narrative refers to "${narrativeName}". Verify correct patient attachment before approval.`,
    });
  }

  // 3. Diagnosis conflict detection
  const hmsDiag = encounter?.diagnosis || '';
  const narrativeDiag =
    narrativeClaims?.statedPrimaryDiagnosis || extractAdmittedDiagnosisSnippet(dischargeSummaryText);

  if (hmsDiag && narrativeDiag) {
    const hmsTokens = normalizeTokens(hmsDiag);
    const narTokens = normalizeTokens(narrativeDiag);
    const overlap = hmsTokens.some((t) => narTokens.includes(t));
    if (hmsTokens.length > 0 && narTokens.length > 0 && !overlap) {
      addConflict({
        field: 'diagnosis',
        severity: 'critical',
        title: 'Diagnosis conflict between HMS encounter and discharge narrative',
        hospitalRecordValue: hmsDiag,
        hospitalRecordSource: encounterSource,
        dischargeDocumentValue: narrativeDiag,
        dischargeDocumentSource: narrativeSource,
        explanation: `HMS encounter diagnosis is "${hmsDiag}", whereas the discharge narrative describes "${narrativeDiag}". Clinician must reconcile diagnosis before publishing instructions.`,
      });
    }
  }

  // 4. Medication mismatch detection (narrative discharge meds missing from HMS prescription list)
  const hmsMedNames = medications.map((m) => String(m.name || '').toLowerCase());
  const narrativeMeds = extractExplicitDischargeMedMentions(dischargeSummaryText);
  const missingFromHms = narrativeMeds.filter(
    (med) => !hmsMedNames.some((hmsName) => hmsName.includes(med) || med.includes(hmsName))
  );

  if (missingFromHms.length > 0 && hmsMedNames.length > 0) {
    addConflict({
      field: 'medications',
      severity: 'high',
      title: 'Discharge narrative references medications not listed in HMS prescriptions',
      hospitalRecordValue: medications.map((m) => `${m.name}${m.strength ? ` ${m.strength}` : ''}`).join(', '),
      hospitalRecordSource: `HMS Prescriptions (${encounter?.external_encounter_id || 'Encounter'})`,
      dischargeDocumentValue: missingFromHms.join(', '),
      dischargeDocumentSource: narrativeSource,
      explanation: `Discharge narrative instructs use of ${missingFromHms.join(', ')}, which is not in the HMS structured prescriptions list. Clinician must confirm active prescriptions.`,
    });
  }

  // 5. Merge any additional Gemini-flagged conflicts without allowing AI to auto-resolve
  if (Array.isArray(narrativeClaims?.conflicts)) {
    for (const aiConflict of narrativeClaims.conflicts) {
      if (!aiConflict?.explanation && !aiConflict?.title) continue;
      addConflict({
        field: aiConflict.field || 'other',
        severity: aiConflict.severity === 'high' ? 'high' : 'critical',
        title: aiConflict.title || 'AI-flagged discrepancy between HMS header and narrative',
        hospitalRecordValue: aiConflict.hospitalRecordValue || 'See HMS patient/encounter record',
        hospitalRecordSource: aiConflict.hospitalRecordSource || headerSource,
        dischargeDocumentValue: aiConflict.dischargeDocumentValue || 'See discharge narrative',
        dischargeDocumentSource: aiConflict.dischargeDocumentSource || narrativeSource,
        explanation: aiConflict.explanation || aiConflict.title,
      });
    }
  }

  return conflicts;
}
