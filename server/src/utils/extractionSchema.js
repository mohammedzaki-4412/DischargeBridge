import { Type } from '@google/genai';
import { z } from 'zod';

const nullableString = z.string().trim().min(1).nullable().catch(null);

const instructionItemSchema = z.object({
  sourceText: nullableString,
  plainExplanation: nullableString,
});

export const extractedFieldsSchema = z.object({
  patientSummary: z
    .object({
      dischargeDate: nullableString,
      departmentOrClinician: nullableString,
      plainLanguageOverview: nullableString,
    })
    .default({
      dischargeDate: null,
      departmentOrClinician: null,
      plainLanguageOverview: null,
    }),
  medications: z
    .array(
      z.object({
        id: z.string().trim().min(1).optional(),
        name: nullableString,
        strength: nullableString,
        dose: nullableString,
        frequency: nullableString,
        duration: nullableString,
        sourceText: nullableString,
        plainExplanation: nullableString,
        needsReview: z.boolean().default(true),
        uncertaintyReason: nullableString,
      })
    )
    .default([]),
  followUps: z
    .array(
      z.object({
        id: z.string().trim().min(1).optional(),
        specialtyOrDoctor: nullableString,
        date: nullableString,
        time: nullableString,
        location: nullableString,
        sourceText: nullableString,
        needsReview: z.boolean().default(false),
      })
    )
    .default([]),
  instructions: z
    .object({
      diet: instructionItemSchema.default({ sourceText: null, plainExplanation: null }),
      activity: instructionItemSchema.default({ sourceText: null, plainExplanation: null }),
      woundCare: instructionItemSchema.default({ sourceText: null, plainExplanation: null }),
      precautions: z
        .array(
          z.object({
            sourceText: nullableString,
            plainExplanation: nullableString,
          })
        )
        .default([]),
      emergencyContacts: z
        .array(
          z.object({
            label: nullableString,
            value: nullableString,
          })
        )
        .default([]),
    })
    .default({
      diet: { sourceText: null, plainExplanation: null },
      activity: { sourceText: null, plainExplanation: null },
      woundCare: { sourceText: null, plainExplanation: null },
      precautions: [],
      emergencyContacts: [],
    }),
});

export const extractionOutputSchema = z.object({
  extractedFields: extractedFieldsSchema,
  warnings: z.array(z.string().trim().min(1)).default([]),
});

/**
 * Normalizes Gemini extraction output and enforces safety flags whenever
 * critical medication/follow-up fields are missing.
 */
export function normalizeExtractionOutput(rawPayload) {
  const parsed = extractionOutputSchema.parse(rawPayload);
  const warnings = [...parsed.warnings];

  const medications = parsed.extractedFields.medications.map((med, idx) => {
    const missingCritical = [];
    if (!med.name) missingCritical.push('name');
    if (!med.dose) missingCritical.push('dose');
    if (!med.frequency) missingCritical.push('frequency');

    const needsReview = Boolean(med.needsReview || missingCritical.length > 0 || !med.duration);
    let uncertaintyReason = med.uncertaintyReason;
    if (!uncertaintyReason && missingCritical.length > 0) {
      uncertaintyReason = `Missing ${missingCritical.join(', ')} in uploaded document.`;
    } else if (!uncertaintyReason && !med.duration) {
      uncertaintyReason = 'Duration not specified in uploaded document; confirm with clinician.';
    }

    if (needsReview && uncertaintyReason) {
      const label = med.name || `Medication #${idx + 1}`;
      const warningText = `${label}: ${uncertaintyReason}`;
      if (!warnings.includes(warningText)) {
        warnings.push(warningText);
      }
    }

    return {
      id: med.id || `med-${idx + 1}`,
      name: med.name,
      strength: med.strength,
      dose: med.dose,
      frequency: med.frequency,
      duration: med.duration,
      sourceText: med.sourceText,
      plainExplanation: med.plainExplanation,
      needsReview,
      uncertaintyReason: uncertaintyReason || null,
    };
  });

  const followUps = parsed.extractedFields.followUps.map((fu, idx) => ({
    id: fu.id || `fu-${idx + 1}`,
    specialtyOrDoctor: fu.specialtyOrDoctor,
    date: fu.date,
    time: fu.time,
    location: fu.location,
    sourceText: fu.sourceText,
    needsReview: Boolean(fu.needsReview || !fu.date),
  }));

  const precautions = parsed.extractedFields.instructions.precautions.filter(
    (item) => item.sourceText || item.plainExplanation
  );

  const emergencyContacts = parsed.extractedFields.instructions.emergencyContacts.filter(
    (item) => item.label || item.value
  );

  return {
    extractedFields: {
      patientSummary: parsed.extractedFields.patientSummary,
      medications,
      followUps,
      instructions: {
        diet: parsed.extractedFields.instructions.diet,
        activity: parsed.extractedFields.instructions.activity,
        woundCare: parsed.extractedFields.instructions.woundCare,
        precautions,
        emergencyContacts,
      },
    },
    warnings,
  };
}

export const GEMINI_EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    extractedFields: {
      type: Type.OBJECT,
      properties: {
        patientSummary: {
          type: Type.OBJECT,
          properties: {
            dischargeDate: { type: Type.STRING, nullable: true },
            departmentOrClinician: { type: Type.STRING, nullable: true },
            plainLanguageOverview: { type: Type.STRING, nullable: true },
          },
          required: ['dischargeDate', 'departmentOrClinician', 'plainLanguageOverview'],
        },
        medications: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, nullable: true },
              strength: { type: Type.STRING, nullable: true },
              dose: { type: Type.STRING, nullable: true },
              frequency: { type: Type.STRING, nullable: true },
              duration: { type: Type.STRING, nullable: true },
              sourceText: { type: Type.STRING, nullable: true },
              plainExplanation: { type: Type.STRING, nullable: true },
              needsReview: { type: Type.BOOLEAN },
              uncertaintyReason: { type: Type.STRING, nullable: true },
            },
            required: [
              'name',
              'strength',
              'dose',
              'frequency',
              'duration',
              'sourceText',
              'plainExplanation',
              'needsReview',
              'uncertaintyReason',
            ],
          },
        },
        followUps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              specialtyOrDoctor: { type: Type.STRING, nullable: true },
              date: { type: Type.STRING, nullable: true },
              time: { type: Type.STRING, nullable: true },
              location: { type: Type.STRING, nullable: true },
              sourceText: { type: Type.STRING, nullable: true },
              needsReview: { type: Type.BOOLEAN },
            },
            required: ['specialtyOrDoctor', 'date', 'time', 'location', 'sourceText', 'needsReview'],
          },
        },
        instructions: {
          type: Type.OBJECT,
          properties: {
            diet: {
              type: Type.OBJECT,
              properties: {
                sourceText: { type: Type.STRING, nullable: true },
                plainExplanation: { type: Type.STRING, nullable: true },
              },
              required: ['sourceText', 'plainExplanation'],
            },
            activity: {
              type: Type.OBJECT,
              properties: {
                sourceText: { type: Type.STRING, nullable: true },
                plainExplanation: { type: Type.STRING, nullable: true },
              },
              required: ['sourceText', 'plainExplanation'],
            },
            woundCare: {
              type: Type.OBJECT,
              properties: {
                sourceText: { type: Type.STRING, nullable: true },
                plainExplanation: { type: Type.STRING, nullable: true },
              },
              required: ['sourceText', 'plainExplanation'],
            },
            precautions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourceText: { type: Type.STRING, nullable: true },
                  plainExplanation: { type: Type.STRING, nullable: true },
                },
                required: ['sourceText', 'plainExplanation'],
              },
            },
            emergencyContacts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING, nullable: true },
                  value: { type: Type.STRING, nullable: true },
                },
                required: ['label', 'value'],
              },
            },
          },
          required: ['diet', 'activity', 'woundCare', 'precautions', 'emergencyContacts'],
        },
      },
      required: ['patientSummary', 'medications', 'followUps', 'instructions'],
    },
  },
  required: ['extractedFields', 'warnings'],
};
