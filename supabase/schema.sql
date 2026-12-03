-- DischargeBridge Supabase Schema & Row Level Security (RLS)
-- Run this script once in Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- 1. Patient Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

-- Auto-create profile row on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Uploaded Discharge Documents
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null,
  status text not null default 'uploaded' check (status in ('uploaded', 'processing', 'needs_review', 'confirmed', 'failed')),
  latest_extraction_id uuid,
  uploaded_at timestamptz not null default now()
);

create index if not exists idx_documents_user_uploaded
  on public.documents (user_id, uploaded_at desc);

alter table public.documents enable row level security;

drop policy if exists "Users manage own documents" on public.documents;
create policy "Users manage own documents"
  on public.documents for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. AI Extractions (Drafts requiring patient review)
create table if not exists public.extractions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_document_id uuid not null references public.documents(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'superseded')),
  extracted_fields jsonb not null,
  warnings jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now()
);

create index if not exists idx_extractions_user_doc
  on public.extractions (user_id, source_document_id, created_at desc);

alter table public.extractions enable row level security;

drop policy if exists "Users manage own extractions" on public.extractions;
create policy "Users manage own extractions"
  on public.extractions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Confirmed Recovery Plans
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_document_id uuid not null references public.documents(id) on delete cascade,
  source_extraction_id uuid not null references public.extractions(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'archived')),
  confirmed_fields jsonb not null,
  confirmed_at timestamptz not null default now()
);

create index if not exists idx_plans_user_confirmed
  on public.plans (user_id, confirmed_at desc);

alter table public.plans enable row level security;

drop policy if exists "Users manage own plans" on public.plans;
create policy "Users manage own plans"
  on public.plans for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Patient Reminders (only created from confirmed plans)
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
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

create index if not exists idx_reminders_user_due
  on public.reminders (user_id, due_at asc);

alter table public.reminders enable row level security;

drop policy if exists "Users manage own reminders" on public.reminders;
create policy "Users manage own reminders"
  on public.reminders for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6. Table & Schema Grants (required on newer Supabase projects for service_role & authenticated)
grant usage on schema public to anon, authenticated, service_role;
grant all on table
  public.profiles,
  public.documents,
  public.extractions,
  public.plans,
  public.reminders
to service_role, authenticated;
grant all on all sequences in schema public to service_role, authenticated;

-- 7. Private Storage Bucket & Per-User Policies
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'discharge-documents',
  'discharge-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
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
    and (storage.foldername(name))[1] = auth.uid()::text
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
