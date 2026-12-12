# Staging PostgreSQL preparation

This directory is deliberately outside `supabase/migrations/`, so the staging
schema is not picked up by the existing `supabase db push` command. Do not run
the SQL or importer until the staging project and this plan are approved.

## Schema choice and migration order

The repository currently contains two independent PostgreSQL models:

1. `supabase/migrations/20261115000100_cm_library_core.sql` and
   `20261119000100_half_day_seat_bookings.sql` define the Supabase Auth/RLS
   `public.*` model.
2. `supabase/migrations/20261125000100_express_api_tables.sql` defines a
   partial `public.app_*` mirror for the Express API.

The staging Express API schema is `library_app.*`. This keeps both existing
models untouched and avoids silently accepting incompatible `CREATE TABLE IF
NOT EXISTS` definitions from the partial `app_*` migration. The Express API
remains on SQLite until a separately approved adapter cutover; the new pool
module is not imported by `server/index.mjs`.

After approval, verify the staging project reference and secret store, back up
the staging project, then apply only `001_library_app_schema.sql` using the
staging-only `DATABASE_URL`, for example with `psql -v ON_ERROR_STOP=1 -f`.
Do not use `supabase db push` for this file and do not point the command at the
production project. The migration refuses a non-empty `library_app` schema.

## Backend connection

Set `DATABASE_URL` and `SUPABASE_STAGING_PROJECT_REF` only in the staging
backend's secret environment. `DATABASE_URL` is not an Expo variable and must
never use an `EXPO_PUBLIC_` prefix. The pool module uses TLS certificate
validation, a small connection pool, and `search_path=library_app,public`.
It connects lazily and does not change the current SQLite API behavior.

`SUPABASE_DB_URL` is an older example variable in the project template; the
prepared staging adapter reads `DATABASE_URL` only.

## Data import

The exporter opens SQLite in `mode=ro`. A default run reads SQLite and prints
row counts only; it does not open a PostgreSQL connection. The explicit
`--apply --confirm-staging` mode also requires the URL identity to match
`SUPABASE_STAGING_PROJECT_REF`. It imports in FK order in one PostgreSQL
transaction, uses ID-based upserts for repeatability, checks source/target row
counts, and rolls back the whole import on any error. It never deletes target
rows. Re-running is safe only while staging contains exactly the same source
dataset; count mismatches fail closed.

The current local SQLite file has 15 physical tables. It does not contain
`library_subscription_orders`, although current API DDL defines it, so the
target schema includes that table and the importer treats the source table as
optional. The importer also adds the server-required
`libraries.subscription_status` and `libraries.expiry_date` fields when they
are absent from the source and derives them from the latest subscription.

For `subscriptions`, the importer preserves SQLite `rowid` as `legacy_rowid`
so equal `created_at` values retain their existing latest-row ordering. It
converts booleans, date values, and timestamps; it preserves IDs, text month
keys, password hashes, payment QR data, and fee screenshot data.

## Validation

Before an approved import, review a dry-run row-count report and verify the
source file timestamp and backup. After schema creation and import, check:

- all 16 target tables exist and source/target row counts match;
- all foreign keys are valid and all unique constraints hold;
- IDs and key relationships match, including one library per source ID,
  student/library links, attendance links, fee month uniqueness, and provider
  order IDs;
- half-day/full-day seat overlap is rejected by the PostgreSQL exclusion
  constraint;
- subscription status/expiry matches the latest paid subscription;
- existing login, password reset, role checks, refresh/revocation, seat booking,
  attendance, fee, notice, deletion, and payment API contracts pass against
  staging;
- no browser/native bundle contains `DATABASE_URL` or a PostgreSQL credential.

The SQLite source remains the untouched rollback snapshot. For rollback after a
future cutover, stop API writes, restore the prior API build/configuration, and
point it back to the preserved SQLite file. Any writes accepted by PostgreSQL
after cutover must be exported and reconciled before resuming SQLite writes.

## Approval gate

No migration or import has been run. The next step requires explicit approval
to connect to the staging project and execute the schema migration/import.
