import { z } from 'zod';

const nullableTrimmedString = z
  .string()
  .trim()
  .transform((val) => (val.length > 0 ? val : null))
  .nullable()
  .optional()
  .transform((val) => val ?? null);

const medicationInputSchema = z.union([
  z.string().trim().min(1).transform((raw) => ({
    name: raw,
    strength: null,
    dose: null,
    frequency: null,
    duration: null,
    instructions: raw,
    source_text: raw,
  })),
  z.object({
    name: z.string().trim().min(1),
    strength: nullableTrimmedString,
    dose: nullableTrimmedString,
    frequency: nullableTrimmedString,
    duration: nullableTrimmedString,
    instructions: nullableTrimmedString,
    source_text: nullableTrimmedString,
  }),
]);

const labReportInputSchema = z.union([
  z.string().trim().min(1).transform((raw) => ({
    test_name: raw,
    result: null,
    unit: null,
    reference_range: null,
    status: null,
    recorded_at: null,
    notes: raw,
  })),
  z.object({
    test_name: z.string().trim().min(1),
    result: nullableTrimmedString,
    unit: nullableTrimmedString,
    reference_range: nullableTrimmedString,
    status: nullableTrimmedString,
    recorded_at: nullableTrimmedString,
    notes: nullableTrimmedString,
  }),
]);

export const hospitalDischargeEventSchema = z
  .object({
    event_id: z.string().trim().min(1, 'event_id is required').max(120),
    event_type: z.literal('patient.discharged', {
      errorMap: () => ({ message: 'event_type must be "patient.discharged"' }),
    }),
    hospital_id: z.string().trim().min(1, 'hospital_id is required').max(80),
    patient: z.object({
      external_patient_id: z
        .string()
        .trim()
        .min(1, 'patient.external_patient_id is required')
        .max(120),
      name: z.string().trim().min(1, 'patient.name is required').max(160),
      age: z.number().int().min(0).max(130).nullable().optional().default(null),
      email: z
        .string()
        .trim()
        .email('patient.email must be a valid email address')
        .nullable()
        .optional()
        .or(z.literal('').transform(() => null))
        .default(null),
      phone: nullableTrimmedString,
    }),
    encounter: z.object({
      external_encounter_id: z
        .string()
        .trim()
        .min(1, 'encounter.external_encounter_id is required')
        .max(120),
      diagnosis: nullableTrimmedString,
      discharge_date: z
        .string()
        .trim()
        .refine((val) => !Number.isNaN(Date.parse(val)), {
          message: 'encounter.discharge_date must be a valid ISO date',
        }),
    }),
    medications: z.array(medicationInputSchema).default([]),
    lab_reports: z.array(labReportInputSchema).default([]),
    discharge_summary: z.object({
      text: nullableTrimmedString,
      document_url: z
        .string()
        .trim()
        .url('discharge_summary.document_url must be a valid URL')
        .nullable()
        .optional()
        .or(z.literal('').transform(() => null))
        .default(null),
    }),
    follow_up_date: z
      .string()
      .trim()
      .refine((val) => !Number.isNaN(Date.parse(val)), {
        message: 'follow_up_date must be a valid ISO date',
      })
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null))
      .default(null),
    consent: z.object({
      status: z.enum(['granted', 'revoked', 'pending', 'denied']),
      recorded_at: z
        .string()
        .trim()
        .refine((val) => !Number.isNaN(Date.parse(val)), {
          message: 'consent.recorded_at must be a valid ISO timestamp',
        }),
    }),
  })
  .superRefine((data, ctx) => {
    if (!data.discharge_summary.text && !data.discharge_summary.document_url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discharge_summary'],
        message: 'discharge_summary.text or discharge_summary.document_url is required.',
      });
    }
  });

/**
 * Validates and normalizes an incoming hospital discharge webhook payload.
 */
export function validateHospitalDischargePayload(rawBody) {
  return hospitalDischargeEventSchema.safeParse(rawBody);
}
