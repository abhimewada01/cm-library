ALTER TABLE "library_app"."libraries" ADD COLUMN IF NOT EXISTS "floor_count" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "floor_number" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "aadhaar_encrypted" text;
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "aadhaar_last4" char(4);
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "parent_mobile" text;
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "emergency_mobile" text;
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD COLUMN IF NOT EXISTS "whatsapp_opt_in" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "library_app"."users" ADD COLUMN IF NOT EXISTS "password_reset_required" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "library_app"."users" ADD COLUMN IF NOT EXISTS "session_version" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "library_app"."library_floors" (
  "id" text PRIMARY KEY,
  "library_id" text NOT NULL REFERENCES "library_app"."libraries"("id"),
  "floor_number" integer NOT NULL CHECK ("floor_number" > 0),
  "floor_name" text NOT NULL,
  "seat_count" integer NOT NULL CHECK ("seat_count" >= 0),
  CONSTRAINT "library_floors_number_unique" UNIQUE ("library_id", "floor_number")
);
--> statement-breakpoint
INSERT INTO "library_app"."library_floors" ("id", "library_id", "floor_number", "floor_name", "seat_count")
SELECT l."id" || ':floor:1', l."id", 1, 'Ground floor', l."seat_count"
FROM "library_app"."libraries" l
ON CONFLICT ("library_id", "floor_number") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "library_app"."students" DROP CONSTRAINT IF EXISTS "students_approved_seat_no_overlap";
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD CONSTRAINT "students_floor_number_positive" CHECK ("floor_number" > 0);
--> statement-breakpoint
ALTER TABLE "library_app"."students" ADD CONSTRAINT "students_approved_seat_no_overlap" EXCLUDE USING gist ("library_id" WITH =, "floor_number" WITH =, "seat_number" WITH =, "seat_slot_range" WITH &&) WHERE ("seat_number" IS NOT NULL AND "status" = 'approved');
