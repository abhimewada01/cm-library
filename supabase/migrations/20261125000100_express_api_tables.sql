-- Durable Postgres tables for the existing Express API.
-- The API connects with its server-only SUPABASE_DB_URL; app clients cannot access these tables directly.
create table if not exists public.app_users (
  id text primary key,
  role text not null check (role in ('super_admin','library_admin','student')),
  name text not null,
  username text unique,
  mobile text unique,
  email text unique,
  password_hash text not null,
  active integer not null default 0,
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_libraries (
  id text primary key,
  public_code text unique,
  admin_id text not null references public.app_users(id),
  name text not null,
  place text not null,
  seat_count integer not null,
  status text not null default 'pending',
  submitted_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  reviewed_at text,
  payment_qr_data text
);

create table if not exists public.app_subscriptions (
  id text primary key,
  library_id text not null references public.app_libraries(id),
  plan text not null,
  amount double precision not null,
  starts_on text not null,
  ends_on text not null,
  payment_status text not null,
  recorded_by text not null references public.app_users(id),
  created_at text not null
);

create table if not exists public.app_students (
  id text primary key,
  user_id text not null references public.app_users(id),
  library_id text not null references public.app_libraries(id),
  seat_number integer,
  seat_shift text not null default 'full_day' check (seat_shift in ('full_day','first_half','second_half')),
  fee double precision not null default 0,
  status text not null default 'pending',
  requested_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  membership_code text unique
);

create table if not exists public.app_attendance (
  id text primary key,
  student_id text not null references public.app_students(id),
  library_id text not null references public.app_libraries(id),
  check_in_at text not null,
  check_out_at text
);

create table if not exists public.app_notices (
  id text primary key,
  library_id text not null references public.app_libraries(id),
  student_id text references public.app_students(id),
  title text not null,
  message text not null,
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_refresh_tokens (
  id text primary key,
  user_id text not null references public.app_users(id),
  expires_at bigint not null,
  revoked integer not null default 0
);

create table if not exists public.app_pin_resets (
  id text primary key,
  user_id text not null references public.app_users(id),
  requested_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  status text not null default 'pending'
);

create table if not exists public.app_fee_payments (
  id text primary key,
  student_id text not null references public.app_students(id),
  library_id text not null references public.app_libraries(id),
  amount double precision not null,
  fee_month text not null,
  paid_on text not null,
  note text not null default '',
  recorded_by text not null references public.app_users(id),
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  unique(student_id, fee_month)
);

create table if not exists public.app_expenses (
  id text primary key,
  library_id text not null references public.app_libraries(id),
  title text not null,
  category text not null,
  amount double precision not null,
  spent_on text not null,
  note text not null default '',
  recorded_by text not null references public.app_users(id),
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_push_devices (
  id text primary key,
  user_id text not null references public.app_users(id),
  expo_push_token text not null unique,
  platform text not null,
  active integer not null default 1,
  updated_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_user_alerts (
  id text primary key,
  recipient_id text not null references public.app_users(id),
  library_id text references public.app_libraries(id),
  kind text not null,
  title text not null,
  body text not null,
  event_key text not null unique,
  data_json text not null default '{}',
  read_at text,
  push_status text not null default 'pending',
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_privacy_consents (
  id text primary key,
  user_id text references public.app_users(id),
  subject_mobile text,
  consent_type text not null,
  policy_version text not null,
  granted_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

create table if not exists public.app_data_deletion_requests (
  id text primary key,
  user_id text not null references public.app_users(id),
  library_id text not null references public.app_libraries(id),
  status text not null default 'pending',
  created_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  reviewed_at text
);

create table if not exists public.app_fee_payment_submissions (
  id text primary key,
  student_id text not null references public.app_students(id),
  library_id text not null references public.app_libraries(id),
  amount double precision not null,
  fee_month text not null,
  receipt_data_url text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  submitted_at text not null default to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  reviewed_at text,
  reviewed_by text references public.app_users(id)
);

create index if not exists app_students_library_status_idx on public.app_students(library_id,status);
create index if not exists app_attendance_student_idx on public.app_attendance(student_id,check_in_at);
create index if not exists app_fees_library_month_idx on public.app_fee_payments(library_id,fee_month);
create index if not exists app_expenses_library_date_idx on public.app_expenses(library_id,spent_on);
create index if not exists app_alerts_recipient_created_idx on public.app_user_alerts(recipient_id,created_at desc);
create index if not exists app_fee_submissions_library_status_idx on public.app_fee_payment_submissions(library_id,status,submitted_at);
