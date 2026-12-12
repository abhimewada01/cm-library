-- STAGING ONLY. Do not place this file under supabase/migrations: the existing
-- public migrations are a separate Supabase Auth/RLS model and may be deployed
-- independently. Apply only to the approved staging project's DATABASE_URL.
-- This migration creates a private schema for the existing Express API and
-- leaves public.* and public.app_* untouched.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'library_app'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  ) THEN
    RAISE EXCEPTION 'library_app is not empty; review the staging schema before applying this one-time migration';
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS library_app;
REVOKE ALL ON SCHEMA library_app FROM PUBLIC, anon, authenticated;

CREATE TABLE library_app.users (
  id text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('super_admin', 'library_admin', 'student')),
  name text NOT NULL,
  username text UNIQUE,
  mobile text UNIQUE,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text
);
CREATE UNIQUE INDEX users_email_lower_unique
  ON library_app.users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE library_app.libraries (
  id text PRIMARY KEY,
  admin_id text NOT NULL REFERENCES library_app.users(id),
  name text NOT NULL,
  place text NOT NULL,
  seat_count integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  public_code text,
  payment_qr_data text,
  subscription_status text NOT NULL DEFAULT 'pending',
  expiry_date date
);
CREATE UNIQUE INDEX libraries_public_code_unique
  ON library_app.libraries(public_code) WHERE public_code IS NOT NULL;
CREATE INDEX libraries_admin_id_idx ON library_app.libraries(admin_id);

CREATE TABLE library_app.subscriptions (
  id text PRIMARY KEY,
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  plan text NOT NULL,
  amount numeric(12,2) NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  payment_status text NOT NULL,
  recorded_by text NOT NULL REFERENCES library_app.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  legacy_rowid bigint
);
CREATE INDEX subscriptions_library_created_idx
  ON library_app.subscriptions(library_id, created_at DESC, legacy_rowid DESC);
CREATE INDEX subscriptions_recorded_by_idx
  ON library_app.subscriptions(recorded_by);

CREATE TABLE library_app.library_subscription_orders (
  id text PRIMARY KEY,
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  plan_id text NOT NULL,
  amount numeric(12,2) NOT NULL,
  term_months integer NOT NULL,
  starts_on date,
  status text NOT NULL DEFAULT 'created',
  payment_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX library_subscription_orders_library_idx
  ON library_app.library_subscription_orders(library_id);
CREATE UNIQUE INDEX library_subscription_orders_payment_unique
  ON library_app.library_subscription_orders(payment_id) WHERE payment_id IS NOT NULL;

CREATE TABLE library_app.students (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES library_app.users(id),
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  seat_number integer,
  fee numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  requested_at timestamptz NOT NULL DEFAULT now(),
  membership_code text UNIQUE,
  seat_shift text NOT NULL DEFAULT 'full_day'
    CHECK (seat_shift IN ('full_day', 'first_half', 'second_half')),
  seat_slot_range int4range GENERATED ALWAYS AS (
    CASE seat_shift
      WHEN 'full_day' THEN int4range(0, 2, '[)')
      WHEN 'first_half' THEN int4range(0, 1, '[)')
      ELSE int4range(1, 2, '[)')
    END
  ) STORED
);
CREATE INDEX students_library_seat_status_idx
  ON library_app.students(library_id, seat_number, status);
CREATE INDEX students_user_id_idx ON library_app.students(user_id);
ALTER TABLE library_app.students
  ADD CONSTRAINT students_approved_seat_no_overlap
  EXCLUDE USING gist (
    library_id WITH =,
    seat_number WITH =,
    seat_slot_range WITH &&
  ) WHERE (seat_number IS NOT NULL AND status = 'approved');

CREATE TABLE library_app.attendance (
  id text PRIMARY KEY,
  student_id text NOT NULL REFERENCES library_app.students(id),
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  check_in_at timestamptz NOT NULL,
  check_out_at timestamptz
);
CREATE INDEX attendance_student_checkin_idx
  ON library_app.attendance(student_id, check_in_at DESC);
CREATE INDEX attendance_library_checkin_idx
  ON library_app.attendance(library_id, check_in_at DESC);

CREATE TABLE library_app.notices (
  id text PRIMARY KEY,
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  title text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  student_id text REFERENCES library_app.students(id)
);
CREATE INDEX notices_library_created_idx
  ON library_app.notices(library_id, created_at DESC);
CREATE INDEX notices_student_idx ON library_app.notices(student_id);

CREATE TABLE library_app.refresh_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES library_app.users(id),
  expires_at bigint NOT NULL,
  revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX refresh_tokens_user_idx ON library_app.refresh_tokens(user_id);

CREATE TABLE library_app.pin_resets (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES library_app.users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending'
);
CREATE INDEX pin_resets_user_status_idx ON library_app.pin_resets(user_id, status);

CREATE TABLE library_app.fee_payments (
  id text PRIMARY KEY,
  student_id text NOT NULL REFERENCES library_app.students(id),
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  amount numeric(12,2) NOT NULL,
  fee_month text NOT NULL,
  paid_on date NOT NULL,
  note text NOT NULL DEFAULT '',
  recorded_by text NOT NULL REFERENCES library_app.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(student_id, fee_month)
);
CREATE INDEX fees_library_month_idx
  ON library_app.fee_payments(library_id, fee_month);
CREATE INDEX fees_recorded_by_idx ON library_app.fee_payments(recorded_by);

CREATE TABLE library_app.expenses (
  id text PRIMARY KEY,
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  title text NOT NULL,
  category text NOT NULL,
  amount numeric(12,2) NOT NULL,
  spent_on date NOT NULL,
  note text NOT NULL DEFAULT '',
  recorded_by text NOT NULL REFERENCES library_app.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_library_spent_idx
  ON library_app.expenses(library_id, spent_on DESC);
CREATE INDEX expenses_recorded_by_idx ON library_app.expenses(recorded_by);

CREATE TABLE library_app.push_devices (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES library_app.users(id),
  expo_push_token text NOT NULL UNIQUE,
  platform text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_devices_user_active_idx
  ON library_app.push_devices(user_id, active);

CREATE TABLE library_app.user_alerts (
  id text PRIMARY KEY,
  recipient_id text NOT NULL REFERENCES library_app.users(id),
  library_id text REFERENCES library_app.libraries(id),
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  event_key text NOT NULL UNIQUE,
  data_json text NOT NULL DEFAULT '{}',
  read_at timestamptz,
  push_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX alerts_recipient_created_idx
  ON library_app.user_alerts(recipient_id, created_at DESC);
CREATE INDEX alerts_library_idx ON library_app.user_alerts(library_id);

CREATE TABLE library_app.privacy_consents (
  id text PRIMARY KEY,
  user_id text REFERENCES library_app.users(id),
  subject_mobile text,
  consent_type text NOT NULL,
  policy_version text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX privacy_consents_user_idx ON library_app.privacy_consents(user_id);

CREATE TABLE library_app.data_deletion_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES library_app.users(id),
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE INDEX deletion_requests_library_status_idx
  ON library_app.data_deletion_requests(library_id, status);
CREATE INDEX deletion_requests_user_idx
  ON library_app.data_deletion_requests(user_id);

CREATE TABLE library_app.fee_payment_submissions (
  id text PRIMARY KEY,
  student_id text NOT NULL REFERENCES library_app.students(id),
  library_id text NOT NULL REFERENCES library_app.libraries(id),
  amount numeric(12,2) NOT NULL,
  fee_month text NOT NULL,
  receipt_data_url text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text REFERENCES library_app.users(id)
);
CREATE INDEX fee_submissions_library_status_submitted_idx
  ON library_app.fee_payment_submissions(library_id, status, submitted_at);
CREATE INDEX fee_submissions_student_month_idx
  ON library_app.fee_payment_submissions(student_id, fee_month);

COMMIT;
