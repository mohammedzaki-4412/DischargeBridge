-- DischargeBridge Supabase Schema & Row Level Security (RLS)
-- Safe to run on a fresh project or to upgrade an existing DischargeBridge database.
-- Run this script in Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- 1. User Profiles (Patients, Clinicians, Coordinators)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'patient' check (role in ('patient', 'clinician', 'coordinator', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists role text not null default 'patient';
alter table public.profiles
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check
      check (role in ('patient', 'clinician', 'coordinator', 'admin'));
  end if;
end $$;

alter table public.profiles enable row level security;

create or replace function public.is_hospital_staff()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('clinician', 'coordinator', 'admin')
  );
$$;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id or public.is_hospital_staff());

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id and role = 'patient');

-- 2. Internal Patient Records (supports hospital-imported patients before & after Auth signup)
create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  age integer check (age is null or (age >= 0 and age <= 130)),
  email text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_patients_auth_user_id
  on public.patients (auth_user_id);

create index if not exists idx_patients_email_lower
  on public.patients (lower(email));

alter table public.patients enable row level security;

drop policy if exists "Patients view own record or staff view all" on public.patients;
create policy "Patients view own record or staff view all"
  on public.patients for select
  using (auth_user_id = auth.uid() or public.is_hospital_staff());

drop policy if exists "Patients update own record" on public.patients;
create policy "Patients update own record"
  on public.patients for update
  using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

-- 3. Hospital Integrations & External Patient Mappings
create table if not exists public.hospital_integrations (
  id uuid primary key default gen_random_uuid(),
  hospital_id text not null unique,
  hospital_name text not null,
  api_key_hash text,
  is_active boolean not null default true,
  webhook_url text,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.hospital_integrations enable row level security;

drop policy if exists "Staff can view hospital integrations" on public.hospital_integrations;
create policy "Staff can view hospital integrations"
  on public.hospital_integrations for select
  using (public.is_hospital_staff());

create table if not exists public.hospital_patient_mappings (
  id uuid primary key default gen_random_uuid(),
  hospital_id text not null,
  external_patient_id text not null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (hospital_id, external_patient_id)
);

create index if not exists idx_hpm_patient_id
  on public.hospital_patient_mappings (patient_id);

alter table public.hospital_patient_mappings enable row level security;

drop policy if exists "Patient or staff can view hospital mappings" on public.hospital_patient_mappings;
create policy "Patient or staff can view hospital mappings"
  on public.hospital_patient_mappings for select
  using (
    public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

-- 4. Uploaded & Hospital Discharge Documents
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  recovery_case_id uuid,
  source_type text not null default 'patient_upload' check (source_type in ('patient_upload', 'hospital_integration')),
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null,
  source_text text,
  external_document_url text,
  status text not null default 'uploaded' check (status in ('uploaded', 'processing', 'needs_review', 'confirmed', 'rejected', 'failed')),
  latest_extraction_id uuid,
  uploaded_at timestamptz not null default now()
);

alter table public.documents alter column user_id drop not null;
alter table public.documents add column if not exists patient_id uuid references public.patients(id) on delete cascade;
alter table public.documents add column if not exists recovery_case_id uuid;
alter table public.documents add column if not exists source_type text not null default 'patient_upload';
alter table public.documents add column if not exists source_text text;
alter table public.documents add column if not exists external_document_url text;

alter table public.documents drop constraint if exists documents_status_check;
alter table public.documents
  add constraint documents_status_check
  check (status in ('uploaded', 'processing', 'needs_review', 'confirmed', 'rejected', 'failed'));

alter table public.documents drop constraint if exists documents_source_type_check;
alter table public.documents
  add constraint documents_source_type_check
  check (source_type in ('patient_upload', 'hospital_integration'));

create index if not exists idx_documents_user_uploaded
  on public.documents (user_id, uploaded_at desc);

create index if not exists idx_documents_patient_uploaded
  on public.documents (patient_id, uploaded_at desc);

alter table public.documents enable row level security;

drop policy if exists "Users manage own documents" on public.documents;
create policy "Users manage own documents"
  on public.documents for all
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    or public.is_hospital_staff()
  );

-- 5. AI Extractions (Drafts requiring patient or clinician verification)
create table if not exists public.extractions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  recovery_case_id uuid,
  source_document_id uuid not null references public.documents(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'superseded', 'rejected')),
  extracted_fields jsonb not null,
  warnings jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now()
);

alter table public.extractions alter column user_id drop not null;
alter table public.extractions add column if not exists patient_id uuid references public.patients(id) on delete cascade;
alter table public.extractions add column if not exists recovery_case_id uuid;

alter table public.extractions drop constraint if exists extractions_status_check;
alter table public.extractions
  add constraint extractions_status_check
  check (status in ('draft', 'confirmed', 'superseded', 'rejected'));

create index if not exists idx_extractions_user_doc
  on public.extractions (user_id, source_document_id, created_at desc);

create index if not exists idx_extractions_case
  on public.extractions (recovery_case_id, created_at desc);

alter table public.extractions enable row level security;

drop policy if exists "Users manage own extractions" on public.extractions;
create policy "Users manage own extractions"
  on public.extractions for all
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    or public.is_hospital_staff()
  );

-- 6. Confirmed / Approved Recovery Plans
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  recovery_case_id uuid,
  source_document_id uuid not null references public.documents(id) on delete cascade,
  source_extraction_id uuid not null references public.extractions(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'archived')),
  origin text not null default 'patient_upload' check (origin in ('patient_upload', 'hospital_integration')),
  approval_status text not null default 'patient_attested' check (approval_status in ('patient_attested', 'clinician_approved', 'rejected')),
  clinician_approved boolean not null default false,
  clinician_approved_by uuid references auth.users(id) on delete set null,
  clinician_approved_at timestamptz,
  clinician_notes text,
  patient_attested boolean not null default false,
  patient_attested_at timestamptz,
  confirmed_fields jsonb not null,
  confirmed_at timestamptz not null default now()
);

alter table public.plans alter column user_id drop not null;
alter table public.plans add column if not exists patient_id uuid references public.patients(id) on delete cascade;
alter table public.plans add column if not exists recovery_case_id uuid;
alter table public.plans add column if not exists origin text not null default 'patient_upload';
alter table public.plans add column if not exists approval_status text not null default 'patient_attested';
alter table public.plans add column if not exists clinician_approved boolean not null default false;
alter table public.plans add column if not exists clinician_approved_by uuid references auth.users(id) on delete set null;
alter table public.plans add column if not exists clinician_approved_at timestamptz;
alter table public.plans add column if not exists clinician_notes text;
alter table public.plans add column if not exists patient_attested boolean not null default false;
alter table public.plans add column if not exists patient_attested_at timestamptz;

alter table public.plans drop constraint if exists plans_origin_check;
alter table public.plans
  add constraint plans_origin_check
  check (origin in ('patient_upload', 'hospital_integration'));

alter table public.plans drop constraint if exists plans_approval_status_check;
alter table public.plans
  add constraint plans_approval_status_check
  check (approval_status in ('patient_attested', 'clinician_approved', 'rejected'));

create index if not exists idx_plans_user_confirmed
  on public.plans (user_id, confirmed_at desc);

create index if not exists idx_plans_patient_confirmed
  on public.plans (patient_id, confirmed_at desc);

alter table public.plans enable row level security;

drop policy if exists "Users manage own plans" on public.plans;
create policy "Users manage own plans"
  on public.plans for all
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    or public.is_hospital_staff()
  );

-- 7. Patient Reminders (only created from confirmed/approved plans)
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete cascade,
  recovery_case_id uuid,
  plan_id uuid not null references public.plans(id) on delete cascade,
  title text not null,
  type text not null check (type in ('medication', 'appointment', 'care')),
  due_at timestamptz not null,
  schedule_label text,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  completed_at timestamptz,
  source_field text,
  created_at timestamptz not null default now()
);

alter table public.reminders alter column user_id drop not null;
alter table public.reminders add column if not exists patient_id uuid references public.patients(id) on delete cascade;
alter table public.reminders add column if not exists recovery_case_id uuid;

create index if not exists idx_reminders_user_due
  on public.reminders (user_id, due_at asc);

create index if not exists idx_reminders_patient_due
  on public.reminders (patient_id, due_at asc);

alter table public.reminders enable row level security;

drop policy if exists "Users manage own reminders" on public.reminders;
create policy "Users manage own reminders"
  on public.reminders for all
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    or public.is_hospital_staff()
  );

-- 8. Hospital Recovery Cases
create table if not exists public.recovery_cases (
  id uuid primary key default gen_random_uuid(),
  case_code text not null unique,
  patient_id uuid not null references public.patients(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  hospital_id text not null,
  external_patient_id text not null,
  external_encounter_id text not null,
  diagnosis text,
  discharge_date date,
  follow_up_date date,
  medications_payload jsonb not null default '[]'::jsonb,
  lab_reports_payload jsonb not null default '[]'::jsonb,
  discharge_summary_text text,
  discharge_document_url text,
  source_document_id uuid references public.documents(id) on delete set null,
  latest_extraction_id uuid references public.extractions(id) on delete set null,
  approved_plan_id uuid references public.plans(id) on delete set null,
  extraction_status text not null default 'pending' check (
    extraction_status in ('pending', 'processing', 'completed', 'failed')
  ),
  data_conflicts jsonb not null default '[]'::jsonb,
  has_unresolved_conflicts boolean not null default false,
  status text not null default 'pending_clinician_review' check (
    status in ('pending_clinician_review', 'active_monitoring', 'plan_rejected', 'completed', 'closed')
  ),
  priority_score integer not null default 0,
  priority_level text not null default 'low' check (priority_level in ('low', 'moderate', 'high', 'critical')),
  priority_reasons jsonb not null default '[]'::jsonb,
  last_check_in_at timestamptz,
  next_check_in_due_at timestamptz,
  ai_trend_summary text,
  ai_trend_summary_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (hospital_id, external_encounter_id)
);

alter table public.recovery_cases add column if not exists extraction_status text not null default 'pending';
alter table public.recovery_cases add column if not exists data_conflicts jsonb not null default '[]'::jsonb;
alter table public.recovery_cases add column if not exists has_unresolved_conflicts boolean not null default false;

create index if not exists idx_recovery_cases_patient
  on public.recovery_cases (patient_id, created_at desc);

create index if not exists idx_recovery_cases_priority
  on public.recovery_cases (priority_score desc, updated_at desc);

create index if not exists idx_recovery_cases_status
  on public.recovery_cases (status, updated_at desc);

alter table public.recovery_cases enable row level security;

drop policy if exists "Patients view own recovery cases or staff manage" on public.recovery_cases;
create policy "Patients view own recovery cases or staff manage"
  on public.recovery_cases for select
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "Staff can update recovery cases" on public.recovery_cases;
create policy "Staff can update recovery cases"
  on public.recovery_cases for update
  using (public.is_hospital_staff())
  with check (public.is_hospital_staff());

-- 9. Consent Records
create table if not exists public.consent_records (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  hospital_id text not null,
  external_encounter_id text,
  status text not null check (status in ('granted', 'revoked', 'pending', 'denied')),
  recorded_at timestamptz not null,
  source_event_id text,
  verified_by_integration boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_consent_records_patient
  on public.consent_records (patient_id, recorded_at desc);

alter table public.consent_records enable row level security;

drop policy if exists "Patient or staff view consent records" on public.consent_records;
create policy "Patient or staff view consent records"
  on public.consent_records for select
  using (
    public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

-- 10. Integration Events Log (Idempotency & Audit Trail)
create table if not exists public.integration_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null,
  event_type text not null,
  hospital_id text not null,
  payload_hash text not null,
  raw_payload jsonb not null,
  processing_status text not null check (
    processing_status in ('received', 'processed', 'duplicate_ignored', 'rejected', 'failed')
  ),
  http_status integer,
  error_code text,
  error_message text,
  patient_id uuid references public.patients(id) on delete set null,
  recovery_case_id uuid references public.recovery_cases(id) on delete set null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (hospital_id, event_id)
);

create index if not exists idx_integration_events_received
  on public.integration_events (received_at desc);

create index if not exists idx_integration_events_event_id
  on public.integration_events (event_id);

alter table public.integration_events enable row level security;

drop policy if exists "Staff view integration events" on public.integration_events;
create policy "Staff view integration events"
  on public.integration_events for select
  using (public.is_hospital_staff());

-- 11. Daily Recovery Check-Ins
create table if not exists public.recovery_check_ins (
  id uuid primary key default gen_random_uuid(),
  recovery_case_id uuid not null references public.recovery_cases(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  pain_level integer not null check (pain_level >= 0 and pain_level <= 10),
  overall_feeling text not null check (overall_feeling in ('better', 'same', 'worse')),
  medications_taken boolean not null default true,
  temperature_celsius numeric(4,1),
  symptoms jsonb not null default '[]'::jsonb,
  notes text,
  submitted_at timestamptz not null default now()
);

create index if not exists idx_recovery_check_ins_case_submitted
  on public.recovery_check_ins (recovery_case_id, submitted_at desc);

alter table public.recovery_check_ins enable row level security;

drop policy if exists "Patients manage own check-ins and staff view all" on public.recovery_check_ins;
create policy "Patients manage own check-ins and staff view all"
  on public.recovery_check_ins for select
  using (
    auth.uid() = user_id
    or public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "Patients insert own check-ins" on public.recovery_check_ins;
create policy "Patients insert own check-ins"
  on public.recovery_check_ins for insert
  with check (
    auth.uid() = user_id
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

-- 12. Recovery Assessments (Transparent Rule-Based Score Snapshots)
create table if not exists public.recovery_assessments (
  id uuid primary key default gen_random_uuid(),
  recovery_case_id uuid not null references public.recovery_cases(id) on delete cascade,
  check_in_id uuid references public.recovery_check_ins(id) on delete set null,
  priority_score integer not null,
  priority_level text not null check (priority_level in ('low', 'moderate', 'high', 'critical')),
  score_breakdown jsonb not null default '[]'::jsonb,
  triggered_red_flags jsonb not null default '[]'::jsonb,
  missed_check_in_hours numeric,
  ai_trend_summary text,
  assessed_at timestamptz not null default now()
);

create index if not exists idx_recovery_assessments_case
  on public.recovery_assessments (recovery_case_id, assessed_at desc);

alter table public.recovery_assessments enable row level security;

drop policy if exists "Patient or staff view assessments" on public.recovery_assessments;
create policy "Patient or staff view assessments"
  on public.recovery_assessments for select
  using (
    public.is_hospital_staff()
    or exists (
      select 1 from public.recovery_cases rc
      join public.patients p on p.id = rc.patient_id
      where rc.id = recovery_case_id and p.auth_user_id = auth.uid()
    )
  );

-- 13. Recovery Alerts (Deterministic Clinical Escalation Alerts)
create table if not exists public.recovery_alerts (
  id uuid primary key default gen_random_uuid(),
  recovery_case_id uuid not null references public.recovery_cases(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  check_in_id uuid references public.recovery_check_ins(id) on delete set null,
  alert_type text not null check (
    alert_type in ('red_flag_symptom', 'high_pain', 'worsening_trend', 'missed_check_in', 'medication_nonadherence')
  ),
  severity text not null check (severity in ('moderate', 'high', 'critical')),
  title text not null,
  description text not null,
  rule_code text not null,
  status text not null default 'active' check (status in ('active', 'acknowledged', 'resolved')),
  acknowledged_by uuid references auth.users(id) on delete set null,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_recovery_alerts_status
  on public.recovery_alerts (status, created_at desc);

create index if not exists idx_recovery_alerts_case
  on public.recovery_alerts (recovery_case_id, created_at desc);

alter table public.recovery_alerts enable row level security;

drop policy if exists "Patient view own alerts and staff manage all" on public.recovery_alerts;
create policy "Patient view own alerts and staff manage all"
  on public.recovery_alerts for select
  using (
    public.is_hospital_staff()
    or exists (
      select 1 from public.patients p
      where p.id = patient_id and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "Staff update alerts" on public.recovery_alerts;
create policy "Staff update alerts"
  on public.recovery_alerts for update
  using (public.is_hospital_staff())
  with check (public.is_hospital_staff());

-- 14. Staff Actions Audit Log
create table if not exists public.staff_actions (
  id uuid primary key default gen_random_uuid(),
  recovery_case_id uuid not null references public.recovery_cases(id) on delete cascade,
  alert_id uuid references public.recovery_alerts(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text not null,
  actor_name text,
  action_type text not null check (
    action_type in (
      'plan_approved',
      'plan_rejected',
      'plan_edited',
      'alert_acknowledged',
      'alert_resolved',
      'follow_up_call',
      'follow_up_note',
      'monitoring_reassessed'
    )
  ),
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_staff_actions_case
  on public.staff_actions (recovery_case_id, created_at desc);

alter table public.staff_actions enable row level security;

drop policy if exists "Staff manage staff actions" on public.staff_actions;
create policy "Staff manage staff actions"
  on public.staff_actions for all
  using (public.is_hospital_staff())
  with check (public.is_hospital_staff());

-- 15. Auto-create profile row on signup & link any pre-imported hospital patient by verified email
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  matched_patient_id uuid;
begin
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    'patient'
  )
  on conflict (id) do nothing;

  if new.email is not null then
    select id into matched_patient_id
    from public.patients
    where lower(email) = lower(new.email)
      and auth_user_id is null
    order by created_at asc
    limit 1;

    if matched_patient_id is not null then
      update public.patients
      set auth_user_id = new.id,
          updated_at = now()
      where id = matched_patient_id;

      update public.recovery_cases set user_id = new.id where patient_id = matched_patient_id and user_id is null;
      update public.documents set user_id = new.id where patient_id = matched_patient_id and user_id is null;
      update public.extractions set user_id = new.id where patient_id = matched_patient_id and user_id is null;
      update public.plans set user_id = new.id where patient_id = matched_patient_id and user_id is null;
      update public.reminders set user_id = new.id where patient_id = matched_patient_id and user_id is null;
      update public.recovery_check_ins set user_id = new.id where patient_id = matched_patient_id and user_id is null;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 16. Table & Schema Grants
grant usage on schema public to anon, authenticated, service_role;
grant all on table
  public.profiles,
  public.patients,
  public.hospital_integrations,
  public.hospital_patient_mappings,
  public.documents,
  public.extractions,
  public.plans,
  public.reminders,
  public.recovery_cases,
  public.consent_records,
  public.integration_events,
  public.recovery_check_ins,
  public.recovery_assessments,
  public.recovery_alerts,
  public.staff_actions
to service_role, authenticated;
grant all on all sequences in schema public to service_role, authenticated;

-- 17. Private Storage Bucket & Per-User Policies
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'discharge-documents',
  'discharge-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'text/plain', 'application/json']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can read own discharge files" on storage.objects;
create policy "Users can read own discharge files"
  on storage.objects for select
  using (
    bucket_id = 'discharge-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_hospital_staff()
    )
  );

drop policy if exists "Users can upload own discharge files" on storage.objects;
create policy "Users can upload own discharge files"
  on storage.objects for insert
  with check (
    bucket_id = 'discharge-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own discharge files" on storage.objects;
create policy "Users can delete own discharge files"
  on storage.objects for delete
  using (
    bucket_id = 'discharge-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
