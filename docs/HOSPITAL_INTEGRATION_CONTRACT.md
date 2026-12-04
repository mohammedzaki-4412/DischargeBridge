# DischargeBridge Hospital Integration Contract

This document defines the event-driven HTTP contract between the external **Mock Hospital Management System** and **DischargeBridge**.

## Endpoint

```
POST /api/integrations/hospital/discharge
Content-Type: application/json
x-hospital-secret: <HOSPITAL_INTEGRATION_SECRET>
```

Optional header:
- `x-hospital-id`: If provided, must match `body.hospital_id` (otherwise `403 HOSPITAL_CONTEXT_MISMATCH`).
- Alternatively, `Authorization: Bearer <HOSPITAL_INTEGRATION_SECRET>` or `x-api-key: <HOSPITAL_INTEGRATION_SECRET>` is accepted.

## Request Payload (`application/json`)

```json
{
  "event_id": "EVT-001",
  "event_type": "patient.discharged",
  "hospital_id": "HOSP-001",
  "patient": {
    "external_patient_id": "PAT-001",
    "name": "Ravi Kumar",
    "age": 62,
    "email": "ravi@example.test",
    "phone": "9000000000"
  },
  "encounter": {
    "external_encounter_id": "ENC-001",
    "diagnosis": "Post-surgery recovery",
    "discharge_date": "2026-12-03"
  },
  "medications": [],
  "lab_reports": [],
  "discharge_summary": {
    "text": "Fictional discharge summary text",
    "document_url": null
  },
  "follow_up_date": "2026-12-10",
  "consent": {
    "status": "granted",
    "recorded_at": "2026-12-03T10:00:00Z"
  }
}
```

### Field Notes
- `medications`: Array of medication strings OR structured objects (`{ name, strength, dose, frequency, duration, instructions, source_text }`).
- `lab_reports`: Array of lab strings OR structured objects (`{ test_name, result, unit, reference_range, status, recorded_at, notes }`).
- `discharge_summary`: At least one of `text` or `document_url` must be non-null.
- `consent.status`: Must be `"granted"` to enroll the patient into DischargeBridge monitoring (`"revoked"`, `"pending"`, or `"denied"` returns `422 CONSENT_REQUIRED` and logs the rejected event).

## Responses

### `201 Created` (First-time discharge processed)
```json
{
  "success": true,
  "event_id": "EVT-001",
  "patient_id": "INTERNAL-UUID",
  "recovery_case_id": "CASE-UUID",
  "recovery_case_code": "REC-ENC001-XXXX",
  "status": "received",
  "extraction_status": "draft",
  "case_status": "pending_clinician_review"
}
```

### `200 OK` (Idempotent duplicate `event_id` with identical payload)
```json
{
  "success": true,
  "event_id": "EVT-001",
  "patient_id": "INTERNAL-UUID",
  "recovery_case_id": "CASE-UUID",
  "recovery_case_code": "REC-ENC001-XXXX",
  "status": "duplicate_ignored",
  "duplicate": true
}
```

### Error Status Codes
- `400 INVALID_INTEGRATION_PAYLOAD`: Schema validation failed (`error.details` lists offending fields).
- `401 MISSING_INTEGRATION_CREDENTIAL` / `401 INVALID_INTEGRATION_CREDENTIAL`: Secret missing or wrong.
- `403 HOSPITAL_CONTEXT_MISMATCH` / `403 HOSPITAL_INTEGRATION_DISABLED`: Hospital ID mismatch or disabled.
- `409 EVENT_ID_CONFLICT`: Reused `event_id` with a different payload body.
- `422 CONSENT_REQUIRED`: Consent is not `granted`.
- `503 INTEGRATION_NOT_CONFIGURED`: Server `HOSPITAL_INTEGRATION_SECRET` not set.

## Post-Ingest Safety Guarantee
1. Incoming discharge data is stored as an **unverified draft** (`extractions.status = 'draft'`, `recovery_cases.status = 'pending_clinician_review'`).
2. Patients **cannot** see unverified instructions as an official hospital recovery plan until a hospital clinician reviews and approves the plan in DischargeBridge (`/clinician`).
