ALTER TABLE "library_app"."users" ADD COLUMN IF NOT EXISTS "google_subject" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_google_subject_unique" ON "library_app"."users" USING btree ("google_subject") WHERE "google_subject" is not null;
