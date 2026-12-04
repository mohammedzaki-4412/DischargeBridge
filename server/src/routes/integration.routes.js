import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/authenticate.js';
import {
  getHospitalIntegrationStatus,
  listIntegrationEvents,
  processHospitalDischargeEvent,
} from '../services/integration.service.js';

const router = Router();

/**
 * POST /api/integrations/hospital/discharge
 * Event-driven webhook called by the external Mock Hospital Management System
 * when hospital staff click "Discharge Patient".
 */
router.post('/hospital/discharge', async (req, res, next) => {
  try {
    const result = await processHospitalDischargeEvent({
      headers: req.headers,
      rawBody: req.body,
    });
    return res.status(result.httpStatus).json(result.body);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/integrations/hospital/status
 * Staff-only hospital integration connection status, counts, and recent incoming discharge events.
 */
router.get(
  '/hospital/status',
  authenticate,
  requireRole('clinician', 'coordinator', 'admin'),
  async (_req, res, next) => {
    try {
      const status = await getHospitalIntegrationStatus();
      return res.json(status);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * GET /api/integrations/hospital/events
 * Staff-only audit log of incoming hospital discharge integration events.
 */
router.get(
  '/hospital/events',
  authenticate,
  requireRole('clinician', 'coordinator', 'admin'),
  async (req, res, next) => {
    try {
      const events = await listIntegrationEvents();
      return res.json({ events });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * POST /api/integrations/hospital/simulate-discharge
 * Staff-only demo helper that dispatches a synthetic hospital discharge payload
 * using the server-side secret without ever exposing the secret to the browser.
 */
router.post(
  '/hospital/simulate-discharge',
  authenticate,
  requireRole('clinician', 'coordinator', 'admin'),
  async (req, res, next) => {
    try {
      const secret = process.env.HOSPITAL_INTEGRATION_SECRET?.trim();
      if (!secret) {
        return res.status(503).json({
          error: {
            code: 'INTEGRATION_NOT_CONFIGURED',
            message:
              'HOSPITAL_INTEGRATION_SECRET is not configured in server/.env.',
          },
        });
      }

      const suffix = Date.now().toString().slice(-5);
      const body = req.body && Object.keys(req.body).length > 0
        ? req.body
        : {
            event_id: `EVT-DEMO-${suffix}`,
            event_type: 'patient.discharged',
            hospital_id: process.env.HOSPITAL_INTEGRATION_ID?.trim() || 'HOSP-001',
            patient: {
              external_patient_id: `PAT-DEMO-${suffix}`,
              name: 'Ravi Kumar (Synthetic Demo)',
              age: 62,
              email: req.user.email || `ravi.demo.${suffix}@example.test`,
              phone: '9000000000',
            },
            encounter: {
              external_encounter_id: `ENC-DEMO-${suffix}`,
              diagnosis: 'Post-operative abdominal surgery recovery',
              discharge_date: new Date().toISOString().slice(0, 10),
            },
            medications: [
              {
                name: 'Amoxicillin-Clavulanate',
                strength: '625 mg',
                dose: '1 tablet',
                frequency: 'Twice daily',
                duration: '7 days',
                instructions: 'Take with meals to reduce stomach upset.',
              },
              {
                name: 'Paracetamol',
                strength: '500 mg',
                dose: '1 tablet',
                frequency: 'Every 6-8 hours as needed for pain',
                duration: null,
                instructions: 'Do not exceed 4 tablets in 24 hours.',
              },
            ],
            lab_reports: [
              {
                test_name: 'Hemoglobin',
                result: '12.4',
                unit: 'g/dL',
                reference_range: '12.0 - 16.0',
                status: 'normal',
              },
              {
                test_name: 'WBC Count',
                result: '8.9',
                unit: '10^3/uL',
                reference_range: '4.5 - 11.0',
                status: 'normal',
              },
            ],
            discharge_summary: {
              text: 'Patient Ravi Kumar (62M) discharged in stable condition following uncomplicated abdominal surgery. Keep surgical incision clean and dry. Low-fat soft diet for 5 days; avoid lifting > 5 kg for 3 weeks. Seek urgent emergency care for fever > 38.5C, worsening abdominal pain, chest pain, shortness of breath, or wound redness/pus.',
              document_url: null,
            },
            follow_up_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
              .toISOString()
              .slice(0, 10),
            consent: {
              status: 'granted',
              recorded_at: new Date().toISOString(),
            },
          };

      const result = await processHospitalDischargeEvent({
        headers: { 'x-hospital-secret': secret },
        rawBody: body,
      });

      return res.status(result.httpStatus).json(result.body);
    } catch (err) {
      return next(err);
    }
  }
);

export default router;
