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
      diagnosis: nullableString.optional().default(null),
      plainLanguageOverview: nullableString,
      sourceReference: nullableString.optional().default(null),
    })
    .default({
      dischargeDate: null,
      departmentOrClinician: null,
      diagnosis: null,
      plainLanguageOverview: null,
      sourceReference: null,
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
        sourceReference: nullableString.optional().default(null),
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
        sourceReference: nullableString.optional().default(null),
        needsReview: z.boolean().default(false),
      })
    )
    .default([]),
  labSummaries: z
    .array(
      z.object({
        id: z.string().trim().min(1).optional(),
        testName: nullableString,
        result: nullableString,
        summary: nullableString,
        sourceText: nullableString,
        needsReview: z.boolean().default(false),
      })
    )
    .optional()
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

const narrativeClaimsSchema = z
  .object({
    statedPatientName: nullableString,
    statedAge: z.number().int().min(0).max(130).nullable().catch(null),
    statedGender: nullableString,
    statedPrimaryDiagnosis: nullableString,
    conflicts: z
      .array(
        z.object({
          field: nullableString,
          severity: z.enum(['critical', 'high']).catch('critical'),
          title: nullableString,
          hospitalRecordValue: nullableString,
          hospitalRecordSource: nullableString,
          dischargeDocumentValue: nullableString,
          dischargeDocumentSource: nullableString,
          explanation: nullableString,
        })
      )
      .default([]),
  })
  .optional()
  .default({
    statedPatientName: null,
    statedAge: null,
    statedGender: null,
    statedPrimaryDiagnosis: null,
    conflicts: [],
  });

export const extractionOutputSchema = z.object({
  extractedFields: extractedFieldsSchema,
  warnings: z.array(z.string().trim().min(1)).default([]),
  narrativeClaims: narrativeClaimsSchema,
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
      uncertaintyReason = `Missing ${missingCritical.join(', ')} in hospital discharge record.`;
    } else if (!uncertaintyReason && !med.duration) {
      uncertaintyReason = 'Duration not specified in hospital discharge record; confirm with clinician.';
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
      sourceReference: med.sourceReference || med.sourceText || null,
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
    sourceReference: fu.sourceReference || fu.sourceText || null,
    needsReview: Boolean(fu.needsReview || !fu.date),
  }));

  const labSummaries = (parsed.extractedFields.labSummaries || []).map((lab, idx) => ({
    id: lab.id || `lab-${idx + 1}`,
    testName: lab.testName,
    result: lab.result,
    summary: lab.summary,
    sourceText: lab.sourceText,
    needsReview: Boolean(lab.needsReview),
  }));

  const precautions = parsed.extractedFields.instructions.precautions.filter(
    (item) => item.sourceText || item.plainExplanation
  );

  const emergencyContacts = parsed.extractedFields.instructions.emergencyContacts.filter(
    (item) => item.label || item.value
  );

  return {
    extractedFields: {
      patientSummary: {
        dischargeDate: parsed.extractedFields.patientSummary.dischargeDate,
        departmentOrClinician: parsed.extractedFields.patientSummary.departmentOrClinician,
        diagnosis: parsed.extractedFields.patientSummary.diagnosis || null,
        plainLanguageOverview: parsed.extractedFields.patientSummary.plainLanguageOverview,
        sourceReference: parsed.extractedFields.patientSummary.sourceReference || null,
      },
      medications,
      followUps,
      labSummaries,
      instructions: {
        diet: parsed.extractedFields.instructions.diet,
        activity: parsed.extractedFields.instructions.activity,
        woundCare: parsed.extractedFields.instructions.woundCare,
        precautions,
        emergencyContacts,
      },
    },
    warnings,
    narrativeClaims: parsed.narrativeClaims,
  };
}

export const GEMINI_EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    narrativeClaims: {
      type: Type.OBJECT,
      properties: {
        statedPatientName: { type: Type.STRING, nullable: true },
        statedAge: { type: Type.INTEGER, nullable: true },
        statedGender: { type: Type.STRING, nullable: true },
        statedPrimaryDiagnosis: { type: Type.STRING, nullable: true },
        conflicts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              field: { type: Type.STRING, nullable: true },
              severity: { type: Type.STRING },
              title: { type: Type.STRING, nullable: true },
              hospitalRecordValue: { type: Type.STRING, nullable: true },
              hospitalRecordSource: { type: Type.STRING, nullable: true },
              dischargeDocumentValue: { type: Type.STRING, nullable: true },
              dischargeDocumentSource: { type: Type.STRING, nullable: true },
              explanation: { type: Type.STRING, nullable: true },
            },
            required: [
              'field',
              'severity',
              'title',
              'hospitalRecordValue',
              'hospitalRecordSource',
              'dischargeDocumentValue',
              'dischargeDocumentSource',
              'explanation',
            ],
          },
        },
      },
      required: [
        'statedPatientName',
        'statedAge',
        'statedGender',
        'statedPrimaryDiagnosis',
        'conflicts',
      ],
    },
    extractedFields: {
      type: Type.OBJECT,
      properties: {
        patientSummary: {
          type: Type.OBJECT,
          properties: {
            dischargeDate: { type: Type.STRING, nullable: true },
            departmentOrClinician: { type: Type.STRING, nullable: true },
            diagnosis: { type: Type.STRING, nullable: true },
            plainLanguageOverview: { type: Type.STRING, nullable: true },
            sourceReference: { type: Type.STRING, nullable: true },
          },
          required: [
            'dischargeDate',
            'departmentOrClinician',
            'diagnosis',
            'plainLanguageOverview',
            'sourceReference',
          ],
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
              sourceReference: { type: Type.STRING, nullable: true },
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
              'sourceReference',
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
              sourceReference: { type: Type.STRING, nullable: true },
              needsReview: { type: Type.BOOLEAN },
            },
            required: [
              'specialtyOrDoctor',
              'date',
              'time',
              'location',
              'sourceText',
              'sourceReference',
              'needsReview',
            ],
          },
        },
        labSummaries: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              testName: { type: Type.STRING, nullable: true },
              result: { type: Type.STRING, nullable: true },
              summary: { type: Type.STRING, nullable: true },
              sourceText: { type: Type.STRING, nullable: true },
              needsReview: { type: Type.BOOLEAN },
            },
            required: ['testName', 'result', 'summary', 'sourceText', 'needsReview'],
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
      required: ['patientSummary', 'medications', 'followUps', 'labSummaries', 'instructions'],
    },
  },
  required: ['extractedFields', 'warnings', 'narrativeClaims'],
};
