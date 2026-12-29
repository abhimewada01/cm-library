BEGIN;

ALTER TABLE library_app.users
  ADD COLUMN IF NOT EXISTS google_subject text;

CREATE UNIQUE INDEX IF NOT EXISTS users_google_subject_unique
  ON library_app.users (google_subject)
  WHERE google_subject IS NOT NULL;

COMMIT;
