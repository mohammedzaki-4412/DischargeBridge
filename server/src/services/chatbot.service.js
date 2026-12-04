import { Type } from '@google/genai';
import { z } from 'zod';
import { GEMINI_MODEL, getGeminiClient } from '../config/gemini.js';
import { supabaseAdmin } from '../config/supabase.js';
import { getActivePlan } from './plan.service.js';

const CHAT_DISCLAIMER =
  'Informational support based only on your confirmed discharge plan. This is not medical advice, diagnosis, or a prescription.';

const EMERGENCY_PATTERNS = [
  /\bchest\s+pain\b/i,
  /\b(trouble|difficulty|hard)\s+(breathing|to\s+breathe)\b/i,
  /\bshortness\s+of\s+breath\b/i,
  /\bcan'?t\s+breathe\b/i,
  /\bsevere\s+bleeding\b/i,
  /\buncontrolled\s+bleeding\b/i,
  /\bfaint(ed|ing)?\b/i,
  /\bunconscious\b/i,
  /\bseizure\b/i,
  /\bsuicid(e|al)\b/i,
  /\boverdose\b/i,
  /\bstroke\b/i,
  /\bswelling\s+of\s+(face|lips|tongue|throat)\b/i,
];

const CHAT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: { type: Type.STRING },
    groundedInSource: { type: Type.BOOLEAN },
    notInDocument: { type: Type.BOOLEAN },
    emergencyEscalation: { type: Type.BOOLEAN },
  },
  required: ['answer', 'groundedInSource', 'notInDocument', 'emergencyEscalation'],
};

const chatOutputSchema = z.object({
  answer: z.string().trim().min(1),
  groundedInSource: z.boolean(),
  notInDocument: z.boolean(),
  emergencyEscalation: z.boolean(),
});

const CHAT_SYSTEM_INSTRUCTION = [
  'You are the DischargeBridge patient care-companion assistant.',
  'You MUST answer using ONLY the patient-confirmed discharge plan JSON provided in the prompt.',
  'STRICT SAFETY RULES:',
  '1. Never diagnose conditions, offer a prognosis, or recommend medical treatments.',
  '2. Never prescribe, stop, substitute, or advise changing any medication dose, frequency, or duration. If asked to change a dose or stop/start a medicine, clearly refuse and direct the patient to their prescribing clinician or pharmacist.',
  '3. If the user describes urgent or emergency symptoms, set emergencyEscalation=true, stop giving routine guidance, and instruct them to contact local emergency services or their treating team immediately.',
  '4. If the answer is NOT explicitly contained in the confirmed discharge plan JSON, set notInDocument=true and groundedInSource=false, state clearly that your uploaded discharge instructions do not contain that information, and advise contacting their care team or pharmacist.',
  '5. Never fabricate or extrapolate medication strengths, dosages, timelines, or restrictions.',
  '6. Keep the answer concise, plain-language, and empathetic.',
].join('\n');

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function detectEmergencyIntent(question) {
  if (!question || typeof question !== 'string') return false;
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(question));
}

function buildEmergencyResponse(confirmedFields) {
  const contacts = confirmedFields?.instructions?.emergencyContacts || [];
  const contactText =
    contacts.length > 0
      ? ` Care team contact(s) listed in your document: ${contacts
          .map((c) => `${c.label || 'Contact'}: ${c.value}`)
          .join('; ')}.`
      : '';

  return {
    answer: `Your message mentions symptoms that may need urgent medical attention. Please contact your local emergency services or go to the nearest emergency department immediately, or call your treating care team right away.${contactText}`,
    groundedInSource: false,
    notInDocument: false,
    emergencyEscalation: true,
    disclaimer: CHAT_DISCLAIMER,
  };
}

/**
 * Generates a document-grounded response from confirmed discharge plan data.
 */
export async function answerQuestionWithPlan({ question, confirmedFields }) {
  if (detectEmergencyIntent(question)) {
    return buildEmergencyResponse(confirmedFields);
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw createHttpError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'GEMINI_API_KEY is not configured on the server.'
    );
  }

  const prompt = [
    'Confirmed Discharge Plan JSON:',
    JSON.stringify(confirmedFields, null, 2),
    '',
    `Patient Question: ${question}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: {
      systemInstruction: CHAT_SYSTEM_INSTRUCTION,
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: CHAT_RESPONSE_SCHEMA,
    },
  });

  const text = (response.text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');

  const parsed = chatOutputSchema.parse(JSON.parse(text));

  return {
    answer: parsed.answer,
    groundedInSource: parsed.groundedInSource,
    notInDocument: parsed.notInDocument,
    emergencyEscalation: parsed.emergencyEscalation,
    disclaimer: CHAT_DISCLAIMER,
  };
}

/**
 * Loads the authenticated user's confirmed plan and answers their question within document bounds.
 */
export async function askDocumentChatbot({ uid, patientId = null, planId, question }) {
  const trimmedQuestion = typeof question === 'string' ? question.trim() : '';
  if (!trimmedQuestion) {
    throw createHttpError(400, 'MISSING_QUESTION', 'Please enter a question.');
  }
  if (trimmedQuestion.length > 1000) {
    throw createHttpError(400, 'QUESTION_TOO_LONG', 'Question must be 1000 characters or fewer.');
  }

  let plan = null;
  if (planId) {
    let planQuery = supabaseAdmin
      .from('plans')
      .select('*')
      .eq('id', planId);

    planQuery = patientId
      ? planQuery.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
      : planQuery.eq('user_id', uid);

    const { data: planRow, error } = await planQuery.maybeSingle();

    if (error) {
      throw createHttpError(500, 'PLAN_FETCH_FAILED', error.message);
    }
    if (!planRow || planRow.approval_status === 'rejected') {
      throw createHttpError(404, 'PLAN_NOT_FOUND', 'Confirmed recovery plan not found.');
    }

    const { data: docRow } = await supabaseAdmin
      .from('documents')
      .select('file_name')
      .eq('id', planRow.source_document_id)
      .maybeSingle();

    plan = {
      planId: planRow.id,
      confirmedFields: planRow.confirmed_fields,
      sourceDocumentFileName: docRow?.file_name || null,
    };
  } else {
    const active = await getActivePlan({ uid, patientId });
    if (active) {
      plan = {
        planId: active.planId,
        confirmedFields: active.confirmedFields,
        sourceDocumentFileName: active.sourceDocument?.fileName || null,
      };
    }
  }

  // Always escalate urgent symptoms immediately even before checking plan presence.
  if (detectEmergencyIntent(trimmedQuestion)) {
    return {
      ...buildEmergencyResponse(plan?.confirmedFields),
      planId: plan?.planId || null,
      sourceDocumentFileName: plan?.sourceDocumentFileName || null,
    };
  }

  if (!plan) {
    throw createHttpError(
      400,
      'ACTIVE_PLAN_REQUIRED',
      'Please upload, review, and confirm a discharge plan before using the document-grounded chatbot.'
    );
  }

  const aiResult = await answerQuestionWithPlan({
    question: trimmedQuestion,
    confirmedFields: plan.confirmedFields,
  });

  return {
    ...aiResult,
    planId: plan.planId,
    sourceDocumentFileName: plan.sourceDocumentFileName,
  };
}
