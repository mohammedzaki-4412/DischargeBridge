# DischargeBridge

**AI-powered post-hospitalization care companion**

DischargeBridge helps patients understand and follow the discharge instructions provided by their care team. A patient uploads a discharge summary (PDF or image), reviews and confirms AI-extracted instructions, and uses a single verified recovery record to power their recovery dashboard, reminders, and document-grounded chatbot.

> **Medical Disclaimer:** DischargeBridge is an educational and organizational prototype. It does **not** diagnose conditions, prescribe or alter medications, determine medical recovery, or provide emergency care. Patients must verify all instructions against their clinician-issued discharge document and contact their clinician, pharmacist, or local emergency services for medical advice or urgent symptoms.

---

## Problem

After hospital discharge, patients and families often juggle paper instructions covering medications, follow-up appointments, diet, activity limits, and warning signs. DischargeBridge organizes instructions already provided by the treating care team into one accessible, patient-verified workspace.

---

## Core Features

1. **Authenticated Patient & Staff Access:** Email/password sign-in via Supabase Auth with role-aware access (`patient`, `clinician`, `coordinator`) and Row Level Security (RLS).
2. **Discharge Document Upload:** Upload PDF, JPG, JPEG, or PNG files (up to 10 MB) with client/server MIME, extension, and magic-byte validation into private Supabase Storage.
3. **Mock Hospital Integration API (`POST /api/integrations/hospital/discharge`):** Event-driven discharge webhook with shared-secret verification, consent validation, `event_id` idempotency, external-to-internal patient mapping, integration event logging, and unverified AI extraction.
4. **Structured Gemini Extraction:** Server-side Gemini extraction (`gemini-3.5-flash-lite`) outputs structured JSON (`patientSummary`, `medications`, `followUps`, `instructions`) while leaving missing/unclear details `null` and flagging uncertainties in `warnings`.
5. **Clinician Verification Portal (`/clinician`):** Side-by-side comparison of hospital source records and AI drafts; clinicians correct uncertain fields and approve or reject recovery plans before patients see official hospital instructions.
6. **Mandatory Review & Patient Confirmation:** Self-uploaded extractions remain unverified drafts until the patient reviews, edits, attests, and confirms them; hospital-imported plans remain gated behind clinician approval.
7. **Patient Recovery Portal & Daily Check-In (`/dashboard`, `/plan`, `/check-in`):** Displays approved medications, follow-up appointments, lab summaries, emergency guidance, and daily check-ins with previous check-in history.
8. **Deterministic Recovery Monitoring Engine & Coordinator Hub (`/coordinator`):** Rule-based priority scoring with transparent rule breakdowns, deterministic red-flag and missed check-in alerts, alert acknowledgement/resolution, staff follow-up history, and Gemini-generated decision-support trend summaries.
9. **In-App Reminders & Document-Grounded Chatbot:** Generates reminders from confirmed/approved entries and answers patient questions strictly from verified plans.

---

## Architecture

```mermaid
flowchart TD
    U[Patient Browser - React + Vite] --> AUTH[Supabase Auth]
    U --> API[Express Backend API]
    API --> JWT[Verify Supabase JWT]
    JWT --> STORAGE[Private Supabase Storage]
    JWT --> DB[Supabase Postgres + RLS]
    STORAGE --> AI[Gemini API - Server Only]
    API --> AI
    AI --> DRAFT[Unverified Draft Extraction]
    DRAFT --> REVIEW[Patient Reviews and Confirms]
    REVIEW --> DB
    DB --> DASH[Dashboard and Recovery Plan]
    DB --> REM[In-App Reminders + Optional Browser Alerts]
    DB --> CHAT[Document-Grounded Chatbot]
    CHAT --> AI
```

---

## Technology Stack

| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| Frontend | React 19 + Vite + Tailwind CSS v4 | Responsive mobile-first SPA (320px–1440px) |
| Backend API | Node.js + Express | Auth verification, validation, AI orchestration |
| AI | `@google/genai` (`gemini-3.5-flash-lite`) | Server-side document extraction & grounded chat |
| Auth, DB & Storage | Supabase (Auth, Postgres + RLS, Storage) | Patient accounts, structured tables, private files |

---

## Project Structure

```text
DischargeBridge/
├── client/                  # React + Vite + Tailwind frontend
├── server/                  # Node.js + Express API + Gemini integration
├── supabase/
│   └── schema.sql           # Postgres tables, RLS policies, private bucket rules
└── docs/
    ├── api-contract.example.json
    └── samples/             # Synthetic PDF/PNG demo documents & fallback JSON
```

---

## Local Setup

### 1. Prerequisites
- Node.js 20+ (verified on Node `v24.15.0`)
- A Supabase project
- A Gemini API key (`GEMINI_API_KEY`)

### 2. Configure Supabase
1. Open **Supabase Dashboard → SQL Editor** and execute [supabase/schema.sql](supabase/schema.sql).
2. In **Authentication → Providers → Email**, ensure Email sign-in is enabled (disable **Confirm email** for fast hackathon testing).

### 3. Configure Environment Variables
Copy the `.env.example` templates to `.env` files and populate values locally (**never commit `.env` files**):

- **`server/.env`** (from [server/.env.example](server/.env.example)):
  - `PORT` (default `5000`)
  - `CLIENT_ORIGIN` (default `http://localhost:5173`)
  - `GEMINI_API_KEY` (server-only)
  - `GEMINI_MODEL` (default `gemini-3.5-flash-lite`)
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY` (server-only secret)
  - `SUPABASE_STORAGE_BUCKET` (default `discharge-documents`)
  - `HOSPITAL_INTEGRATION_SECRET` (server-only shared secret for `POST /api/integrations/hospital/discharge`)
  - `HOSPITAL_INTEGRATION_ID` (default `HOSP-001`)
  - `CLINICIAN_EMAILS` / `COORDINATOR_EMAILS` (optional comma-separated staff email allowlists)
  - `ENABLE_DEMO_ROLE_SWITCH` (default `false`; set `true` in local dev only if testing role switching)

- **`client/.env`** (from [client/.env.example](client/.env.example)):
  - `VITE_API_BASE_URL` (default `http://localhost:5000/api`)
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`

### 4. Install Dependencies & Run

```bash
# Terminal 1 — Backend API
npm --prefix server install
npm --prefix server run dev

# Terminal 2 — Frontend SPA
npm --prefix client install
npm --prefix client run dev
```

### 5. Run Verification & Build

```bash
npm --prefix server test
npm --prefix client run build
```

Synthetic test files and integration helpers are available in `docs/` and `server/scripts/`:
- `docs/HOSPITAL_INTEGRATION_CONTRACT.md` — Webhook specification for the external Mock Hospital Management System
- `docs/samples/sample-discharge-event.json` — Sample synthetic hospital discharge event
- `docs/samples/synthetic-discharge-summary.pdf`
- `docs/samples/synthetic-discharge-summary.png`
- `docs/samples/fallback-extraction.json`
- `node server/scripts/send-test-discharge.js` — Sends a test hospital discharge webhook to `POST /api/integrations/hospital/discharge`
- `node server/scripts/seed-demo.js` — Seeds synthetic patient, clinician, and coordinator accounts in Supabase

---

## Limitations & Safety Boundaries
- **Prototype only:** Intended for organizing clinician-provided instructions and operational post-discharge monitoring; clinical effectiveness and risk prediction have not been clinically validated.
- **No clinical authority:** Never diagnoses, prescribes, or modifies dosages. AI recovery trend summaries are decision-support aids for staff only, and emergency alerts are strictly deterministic rule-based checks.
- **Browser notifications:** Optional and active while the app is open with browser permission; in-app reminders are the reliable baseline.
