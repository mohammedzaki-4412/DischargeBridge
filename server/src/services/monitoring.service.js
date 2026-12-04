import { z } from 'zod';
import { GEMINI_MODEL, getGeminiClient, isGeminiConfigured } from '../config/gemini.js';
import { supabaseAdmin } from '../config/supabase.js';

export const PRIORITY_MODEL_DISCLAIMER =
  'Rule-based operational monitoring priority score for care-team triage. Not a clinically validated risk prediction model.';

export const AI_TREND_DISCLAIMER =
  'AI-generated decision-support summary from patient check-in history. Not a medical diagnosis or clinical order.';

export const CONFIGURED_RED_FLAG_SYMPTOMS = [
  {
    code: 'chest_pain',
    label: 'Chest pain or pressure',
    points: 50,
    severity: 'critical',
    ruleCode: 'RULE_RED_FLAG_CHEST_PAIN',
    emergencyGuidance: 'Chest pain requires immediate emergency medical evaluation.',
  },
  {
    code: 'shortness_of_breath',
    label: 'Shortness of breath or trouble breathing',
    points: 50,
    severity: 'critical',
    ruleCode: 'RULE_RED_FLAG_BREATHING',
    emergencyGuidance: 'Difficulty breathing requires immediate emergency care.',
  },
  {
    code: 'severe_bleeding',
    label: 'Uncontrolled or severe bleeding',
    points: 50,
    severity: 'critical',
    ruleCode: 'RULE_RED_FLAG_BLEEDING',
    emergencyGuidance: 'Severe bleeding requires immediate emergency evaluation.',
  },
  {
    code: 'fainting_or_confusion',
    label: 'Fainting, collapse, or new confusion',
    points: 45,
    severity: 'critical',
    ruleCode: 'RULE_RED_FLAG_NEURO',
    emergencyGuidance: 'Fainting or sudden confusion requires urgent emergency attention.',
  },
  {
    code: 'high_fever',
    label: 'Fever above 38.5°C (101.3°F) or chills',
    points: 35,
    severity: 'high',
    ruleCode: 'RULE_RED_FLAG_FEVER',
    emergencyGuidance: 'High post-discharge fever should be evaluated promptly by your care team.',
  },
  {
    code: 'wound_infection',
    label: 'Spreading wound redness, warmth, swelling, or pus',
    points: 30,
    severity: 'high',
    ruleCode: 'RULE_RED_FLAG_WOUND',
    emergencyGuidance: 'Possible wound infection signs require prompt clinical review.',
  },
  {
    code: 'persistent_vomiting',
    label: 'Persistent vomiting or inability to keep fluids down',
    points: 25,
    severity: 'high',
    ruleCode: 'RULE_RED_FLAG_VOMITING',
    emergencyGuidance: 'Inability to tolerate fluids or medications requires prompt care-team contact.',
  },
  {
    code: 'severe_dizziness',
    label: 'Severe dizziness or lightheadedness',
    points: 25,
    severity: 'high',
    ruleCode: 'RULE_RED_FLAG_DIZZINESS',
    emergencyGuidance: 'Severe dizziness requires prompt medical assessment.',
  },
];

const RED_FLAG_MAP = new Map(CONFIGURED_RED_FLAG_SYMPTOMS.map((s) => [s.code, s]));

export const checkInInputSchema = z.object({
  recoveryCaseId: z.string().uuid().optional(),
  painLevel: z.number().int().min(0).max(10),
  overallFeeling: z.enum(['better', 'same', 'worse']),
  medicationsTaken: z.boolean().default(true),
  temperatureCelsius: z.number().min(34).max(43).nullable().optional().default(null),
  symptoms: z.array(z.string().trim().min(1)).max(20).default([]),
  notes: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null))
    .default(null),
});

/**
 * Pure deterministic rule-based monitoring evaluator.
 * Never delegates alert escalation or emergency detection to AI.
 */
export function evaluateRecoveryMonitoring({
  checkIns = [],
  caseStatus = 'active_monitoring',
  monitoringStartedAt = null,
  now = new Date(),
  missedWindowHours = 24,
}) {
  const sortedCheckIns = [...checkIns].sort(
    (a, b) => new Date(b.submitted_at || b.submittedAt).getTime() - new Date(a.submitted_at || a.submittedAt).getTime()
  );

  const latest = sortedCheckIns[0] || null;
  const previous = sortedCheckIns[1] || null;

  const scoreBreakdown = [];
  const alertsToCreate = [];
  const triggeredRedFlags = [];

  if (latest) {
    const latestSymptoms = Array.isArray(latest.symptoms) ? latest.symptoms : [];
    const latestTemp =
      latest.temperature_celsius !== null && latest.temperature_celsius !== undefined
        ? Number(latest.temperature_celsius)
        : latest.temperatureCelsius !== null && latest.temperatureCelsius !== undefined
        ? Number(latest.temperatureCelsius)
        : null;

    const effectiveSymptoms = new Set(latestSymptoms);
    if (latestTemp !== null && !Number.isNaN(latestTemp) && latestTemp >= 38.5) {
      effectiveSymptoms.add('high_fever');
    }

    for (const symptomCode of effectiveSymptoms) {
      const rule = RED_FLAG_MAP.get(symptomCode);
      if (!rule) continue;
      triggeredRedFlags.push(rule.code);
      scoreBreakdown.push({
        ruleCode: rule.ruleCode,
        label: rule.label,
        points: rule.points,
        explanation: `Patient reported red-flag symptom: ${rule.label}.`,
      });
      alertsToCreate.push({
        alert_type: 'red_flag_symptom',
        severity: rule.severity,
        title: `Red-Flag Symptom: ${rule.label}`,
        description: `${rule.emergencyGuidance} (Triggered deterministically by rule ${rule.ruleCode}).`,
        rule_code: rule.ruleCode,
      });
    }

    const painLevel = Number(latest.pain_level ?? latest.painLevel ?? 0);
    if (painLevel >= 8) {
      scoreBreakdown.push({
        ruleCode: 'RULE_HIGH_PAIN',
        label: 'Severe pain reported (8–10/10)',
        points: 30,
        explanation: `Self-reported pain level is ${painLevel}/10.`,
      });
      alertsToCreate.push({
        alert_type: 'high_pain',
        severity: 'high',
        title: `High Pain Reported (${painLevel}/10)`,
        description: `Patient reported pain level ${painLevel}/10 on latest check-in.`,
        rule_code: 'RULE_HIGH_PAIN',
      });
    } else if (painLevel >= 5) {
      scoreBreakdown.push({
        ruleCode: 'RULE_MODERATE_PAIN',
        label: 'Moderate pain reported (5–7/10)',
        points: 15,
        explanation: `Self-reported pain level is ${painLevel}/10.`,
      });
    }

    if (previous) {
      const prevPain = Number(previous.pain_level ?? previous.painLevel ?? 0);
      if (painLevel - prevPain >= 3) {
        scoreBreakdown.push({
          ruleCode: 'RULE_PAIN_SPIKE',
          label: 'Significant pain increase (+3 or more)',
          points: 15,
          explanation: `Pain increased from ${prevPain}/10 to ${painLevel}/10 since the prior check-in.`,
        });
      }
    }

    const latestFeeling = latest.overall_feeling ?? latest.overallFeeling;
    const prevFeeling = previous ? previous.overall_feeling ?? previous.overallFeeling : null;
    if (latestFeeling === 'worse') {
      scoreBreakdown.push({
        ruleCode: 'RULE_FEELING_WORSE',
        label: 'Patient reports feeling worse',
        points: 20,
        explanation: 'Patient selected "worse" for overall recovery status on latest check-in.',
      });

      if (prevFeeling === 'worse') {
        scoreBreakdown.push({
          ruleCode: 'RULE_CONSECUTIVE_WORSENING',
          label: 'Consecutive worsening trend',
          points: 15,
          explanation: 'Patient reported feeling worse on two consecutive check-ins.',
        });
        alertsToCreate.push({
          alert_type: 'worsening_trend',
          severity: 'high',
          title: 'Consecutive Worsening Recovery Trend',
          description: 'Patient reported feeling worse across consecutive daily check-ins.',
          rule_code: 'RULE_CONSECUTIVE_WORSENING',
        });
      } else {
        alertsToCreate.push({
          alert_type: 'worsening_trend',
          severity: 'moderate',
          title: 'Patient Reports Feeling Worse',
          description: 'Patient reported feeling worse compared to baseline recovery.',
          rule_code: 'RULE_FEELING_WORSE',
        });
      }
    }

    const medsTaken = latest.medications_taken ?? latest.medicationsTaken ?? true;
    if (medsTaken === false) {
      scoreBreakdown.push({
        ruleCode: 'RULE_MED_NONADHERENCE',
        label: 'Missed prescribed medications',
        points: 15,
        explanation: 'Patient reported not taking all scheduled medications on latest check-in.',
      });
      alertsToCreate.push({
        alert_type: 'medication_nonadherence',
        severity: 'moderate',
        title: 'Medication Non-Adherence Reported',
        description: 'Patient indicated missed doses on their latest daily recovery check-in.',
        rule_code: 'RULE_MED_NONADHERENCE',
      });
    }
  }

  // Evaluate missed check-ins only for cases under active monitoring
  let missedCheckInHours = 0;
  if (caseStatus === 'active_monitoring') {
    const referenceIso =
      latest?.submitted_at || latest?.submittedAt || monitoringStartedAt || null;
    if (referenceIso) {
      const elapsedHours = (now.getTime() - new Date(referenceIso).getTime()) / (1000 * 60 * 60);
      if (elapsedHours > missedWindowHours) {
        missedCheckInHours = Math.round(elapsedHours * 10) / 10;
        if (elapsedHours >= missedWindowHours * 2) {
          scoreBreakdown.push({
            ruleCode: 'RULE_MISSED_CHECKIN_48H',
            label: 'Missed check-in (>48 hours)',
            points: 30,
            explanation: `No recovery check-in recorded for ${Math.round(elapsedHours)} hours.`,
          });
          alertsToCreate.push({
            alert_type: 'missed_check_in',
            severity: 'high',
            title: `Missed Check-In (${Math.round(elapsedHours)}h overdue)`,
            description: `Patient has not submitted a recovery check-in for ${Math.round(elapsedHours)} hours.`,
            rule_code: 'RULE_MISSED_CHECKIN_48H',
          });
        } else {
          scoreBreakdown.push({
            ruleCode: 'RULE_MISSED_CHECKIN_24H',
            label: 'Missed check-in (>24 hours)',
            points: 15,
            explanation: `No recovery check-in recorded for ${Math.round(elapsedHours)} hours.`,
          });
          alertsToCreate.push({
            alert_type: 'missed_check_in',
            severity: 'moderate',
            title: `Overdue Check-In (${Math.round(elapsedHours)}h)`,
            description: `Patient check-in is overdue by ${Math.round(elapsedHours - missedWindowHours)} hours.`,
            rule_code: 'RULE_MISSED_CHECKIN_24H',
          });
        }
      }
    }
  }

  const rawScore = scoreBreakdown.reduce((sum, item) => sum + item.points, 0);
  const priorityScore = Math.min(100, rawScore);

  const hasCriticalAlert = alertsToCreate.some((a) => a.severity === 'critical');
  let priorityLevel = 'low';
  if (hasCriticalAlert || priorityScore >= 70) {
    priorityLevel = 'critical';
  } else if (priorityScore >= 45) {
    priorityLevel = 'high';
  } else if (priorityScore >= 20) {
    priorityLevel = 'moderate';
  }

  if (scoreBreakdown.length === 0) {
    scoreBreakdown.push({
      ruleCode: 'RULE_BASELINE_STABLE',
      label: 'No escalation rules triggered',
      points: 0,
      explanation: latest
        ? 'Latest check-in shows stable recovery without red-flag symptoms.'
        : 'Monitoring active; awaiting first patient check-in.',
    });
  }

  return {
    priorityScore,
    priorityLevel,
    scoreBreakdown,
    triggeredRedFlags,
    missedCheckInHours,
    alertsToCreate,
    hasEmergencyRedFlag: hasCriticalAlert,
  };
}

/**
 * Generates an AI decision-support recovery trend summary using Gemini from check-in history.
 * Never triggers emergency alerts or diagnoses conditions.
 */
export async function generateRecoveryTrendSummary({
  diagnosis,
  checkIns = [],
  priorityScore,
  priorityLevel,
}) {
  if (!checkIns.length) {
    return 'No daily patient check-ins have been submitted yet.';
  }

  const fallbackSummary = (() => {
    const latest = checkIns[0];
    const pain = latest.pain_level ?? latest.painLevel;
    const feeling = latest.overall_feeling ?? latest.overallFeeling;
    const symptoms = Array.isArray(latest.symptoms) && latest.symptoms.length > 0
      ? latest.symptoms.join(', ')
      : 'none reported';
    return `${checkIns.length} check-in(s) logged. Latest status: feeling "${feeling}", pain ${pain}/10, symptoms: ${symptoms}. Current rule-based triage priority: ${priorityLevel.toUpperCase()} (${priorityScore}/100).`;
  })();

  if (!isGeminiConfigured()) {
    return fallbackSummary;
  }

  const ai = getGeminiClient();
  if (!ai) return fallbackSummary;

  try {
    const condensedHistory = checkIns.slice(0, 10).map((ci) => ({
      submittedAt: ci.submitted_at || ci.submittedAt,
      painLevel: ci.pain_level ?? ci.painLevel,
      overallFeeling: ci.overall_feeling ?? ci.overallFeeling,
      medicationsTaken: ci.medications_taken ?? ci.medicationsTaken,
      temperatureCelsius: ci.temperature_celsius ?? ci.temperatureCelsius ?? null,
      symptoms: ci.symptoms || [],
      notes: ci.notes || null,
    }));

    const prompt = [
      'You are summarizing post-discharge patient check-in trends for a hospital care coordinator.',
      'RULES: Summarize observed patterns concisely in 2-3 sentences. Do NOT diagnose conditions, do NOT prescribe treatments, and do NOT contradict the deterministic alert rules.',
      `Diagnosis context: ${diagnosis || 'Not specified'}`,
      `Current deterministic monitoring priority: ${priorityLevel} (${priorityScore}/100)`,
      `Recent check-ins (newest first): ${JSON.stringify(condensedHistory)}`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: { temperature: 0.2 },
    });

    const text = response.text?.trim();
    return text || fallbackSummary;
  } catch {
    return fallbackSummary;
  }
}

/**
 * Recomputes the deterministic assessment for a recovery case, persists new alerts
 * without duplicating active ones for the same ruleCode, and updates case priority fields.
 */
export async function runMonitoringAssessmentForCase({
  recoveryCaseId,
  triggerCheckInId = null,
  refreshAiSummary = true,
}) {
  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from('recovery_cases')
    .select('*')
    .eq('id', recoveryCaseId)
    .maybeSingle();

  if (caseErr || !caseRow) {
    throw new Error(caseErr?.message || 'Recovery case not found.');
  }

  const { data: checkIns, error: ciErr } = await supabaseAdmin
    .from('recovery_check_ins')
    .select('*')
    .eq('recovery_case_id', recoveryCaseId)
    .order('submitted_at', { ascending: false })
    .limit(30);

  if (ciErr) {
    throw new Error(ciErr.message);
  }

  const monitoringStartedAt = caseRow.approved_plan_id ? caseRow.updated_at : caseRow.created_at;
  const evaluation = evaluateRecoveryMonitoring({
    checkIns: checkIns || [],
    caseStatus: caseRow.status,
    monitoringStartedAt,
  });

  // Deduplicate against currently active alerts with the same rule_code
  const { data: existingActiveAlerts } = await supabaseAdmin
    .from('recovery_alerts')
    .select('id, rule_code')
    .eq('recovery_case_id', recoveryCaseId)
    .eq('status', 'active');

  const activeRuleCodes = new Set((existingActiveAlerts || []).map((a) => a.rule_code));
  const alertsToInsert = evaluation.alertsToCreate
    .filter((a) => !activeRuleCodes.has(a.rule_code))
    .map((a) => ({
      recovery_case_id: recoveryCaseId,
      patient_id: caseRow.patient_id,
      check_in_id: triggerCheckInId,
      ...a,
      status: 'active',
    }));

  if (alertsToInsert.length > 0) {
    await supabaseAdmin.from('recovery_alerts').insert(alertsToInsert);
  }

  let aiTrendSummary = caseRow.ai_trend_summary;
  let aiTrendSummaryAt = caseRow.ai_trend_summary_at;

  if (refreshAiSummary && (checkIns?.length || 0) > 0) {
    aiTrendSummary = await generateRecoveryTrendSummary({
      diagnosis: caseRow.diagnosis,
      checkIns: checkIns || [],
      priorityScore: evaluation.priorityScore,
      priorityLevel: evaluation.priorityLevel,
    });
    aiTrendSummaryAt = new Date().toISOString();
  }

  const latestSubmittedAt = checkIns?.[0]?.submitted_at || caseRow.last_check_in_at || null;
  const nextDueAt =
    caseRow.status === 'active_monitoring'
      ? new Date(
          (latestSubmittedAt ? new Date(latestSubmittedAt).getTime() : Date.now()) +
            24 * 60 * 60 * 1000
        ).toISOString()
      : caseRow.next_check_in_due_at;

  await supabaseAdmin
    .from('recovery_cases')
    .update({
      priority_score: evaluation.priorityScore,
      priority_level: evaluation.priorityLevel,
      priority_reasons: evaluation.scoreBreakdown,
      last_check_in_at: latestSubmittedAt,
      next_check_in_due_at: nextDueAt,
      ai_trend_summary: aiTrendSummary,
      ai_trend_summary_at: aiTrendSummaryAt,
      updated_at: new Date().toISOString(),
    })
    .eq('id', recoveryCaseId);

  await supabaseAdmin.from('recovery_assessments').insert({
    recovery_case_id: recoveryCaseId,
    check_in_id: triggerCheckInId,
    priority_score: evaluation.priorityScore,
    priority_level: evaluation.priorityLevel,
    score_breakdown: evaluation.scoreBreakdown,
    triggered_red_flags: evaluation.triggeredRedFlags,
    missed_check_in_hours: evaluation.missedCheckInHours,
    ai_trend_summary: aiTrendSummary,
  });

  return {
    ...evaluation,
    aiTrendSummary,
    newlyCreatedAlertsCount: alertsToInsert.length,
  };
}
