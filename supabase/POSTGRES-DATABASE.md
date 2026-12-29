# PostgreSQL database migration

This migration creates the `library_app` schema for the Express API's PostgreSQL data model. It is versioned under `supabase/migrations` and can be applied with Supabase CLI after reviewing the target project and taking a database backup.

The migration deliberately aborts if `library_app` already contains tables. It creates its own schema and does not modify `public.*` or `public.app_*`.

**Runtime status:** the current `server/index.mjs` still uses SQLite. Applying this schema alone does not switch the API to PostgreSQL; a PostgreSQL query/transaction adapter and runtime cutover are still needed. Do not set `DATABASE_URL` expecting this migration by itself to make Render use PostgreSQL.

## Docker

`docker compose up --build` builds the web app/API image and starts a local PostgreSQL 17 container. The API's SQLite file is persisted in the `app_data` volume; PostgreSQL's `library_app` schema is initialized in the separate `postgres_data` volume. Since the API has not yet been migrated to the PostgreSQL adapter, app records still go to SQLite. The PostgreSQL container is prepared for the adapter cutover and must not be presented as the active app database yet.

Copy `.env.docker.example` to `.env`, choose strong local-only passwords, then run `docker compose up --build`. The site/API is at `http://localhost:4000`; PostgreSQL is exposed locally at port 5433 by default. Keep `.env` out of Git. The database init SQL runs only when `postgres_data` is first created; changing the migration later does not replay it automatically.

Suggested sequence:

1. Confirm the intended Supabase project and back up its database.
2. Review `20261212000100_library_app_postgres.sql` and apply it only to the intended project.
3. Keep production and staging connection strings in Render secret environment variables, never in `.env.example` or Git.
4. Migrate the API from synchronous SQLite calls to an async PostgreSQL adapter before switching production traffic.
5. Import existing data with the provided staging importer only after reviewing its target safeguards and validating row counts.
