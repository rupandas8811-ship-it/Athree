-- Supabase PostgreSQL Migration for Athree Hospital Appointments
-- Run this in the Supabase SQL Editor to create the permanent appointments table.

create extension if not exists "pgcrypto";

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null unique,
  patient_name text not null,
  mobile_number text not null,
  treatment_id text not null,
  treatment_title text not null,
  preferred_date date not null,
  preferred_time text not null default '10:00 AM - 1:00 PM',
  notes text not null default '',
  consent boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes for fast lookup by booking_reference, mobile_number, and status
create index if not exists idx_appointments_booking_reference on public.appointments (booking_reference);
create index if not exists idx_appointments_mobile_number on public.appointments (mobile_number);
create index if not exists idx_appointments_status on public.appointments (status);
create index if not exists idx_appointments_created_at on public.appointments (created_at desc);

-- Enable Row Level Security (RLS) so patient records are never publicly exposed
alter table public.appointments enable row level security;

-- Revoke public / anon read access; all writes & staff reads go through the backend service_role
drop policy if exists "Service role full access" on public.appointments;
create policy "Service role full access"
  on public.appointments
  for all
  to service_role
  using (true)
  with check (true);
