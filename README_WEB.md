# KitabSetu web stack

The web application is being migrated to SvelteKit. The Android application
remains Expo / React Native and continues to use the existing API until its
web-feature migration is complete.

## Stack

| Area | Technology |
| --- | --- |
| Web UI and routing | Svelte 5, SvelteKit |
| Language | TypeScript |
| Styling | Tailwind CSS 4 |
| Build and development | Vite 8 |
| Development / build runtime | Bun |
| Production server | `@sveltejs/adapter-node`, Node 22 (`node build/index.js`) |
| Database | PostgreSQL, schema `library_app` |
| Database access | Drizzle ORM, postgres-js |
| Form and API validation | Zod |
| Login | Phone number + password/PIN, signed session JWT (`jose`), Bun password hashing |
| Payments | Razorpay |
| File storage | Cloudflare R2, local disk fallback |
| Cache | Redis with in-process fallback |
| PDFs | PDF.js, unpdf |
| Markdown and math | marked, KaTeX |
| Icons | lucide-svelte |
| AI assistant | Gemini with OpenRouter fallback through LangChain |
| Tests | Bun test, Playwright |
| Deployment | Docker, Render |

## Local development

Install Bun 1.x, Node 22, and PostgreSQL. Copy `.env.example` to `.env` and
set `DATABASE_URL`, a random `SESSION_JWT_SECRET` (at least 32 characters),
`AADHAAR_ENCRYPTION_KEY_BASE64` (base64 of exactly 32 random bytes), and the
integrations you want to run. Apply the base SQL migration to a fresh
PostgreSQL database before starting the app. Then apply the tracked SQL updates
with Supabase CLI (for a linked Supabase database) or `bun run db:migrate` for
the Drizzle-managed schema changes:

Generate an Aadhaar encryption key in PowerShell with:

```powershell
$keyBytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($keyBytes)
[Convert]::ToBase64String($keyBytes)
```

```powershell
bun install
bun run db:migrate
bun run check
bun run dev
```

The local site listens on `http://localhost:5173`. `/api/health` checks the
PostgreSQL connection. To use Docker, copy `.env.docker.example` to `.env` and
run `docker compose up --build`; the web service is on port 4000 and PostgreSQL
is on host port 5433 by default.

Never commit `.env` or provider secrets. Keep Razorpay keys server-side; use
test-mode credentials until the payment flow is verified end to end.

Student Aadhaar numbers are encrypted with AES-256-GCM and never shown in full
to the admin UI. Student phone number plus at least one parent or emergency
contact number is required. WhatsApp reminders go only to students who opted in
and still have a fee balance for the selected month. Passwords remain hashed;
admins cannot read existing passwords. The library admin can reset a student
PIN, and the Super Admin can reset a library admin password; each reset returns
a temporary credential once, invalidates existing sessions, and requires a
password change on next sign-in. Admin seat assignment is floor-aware, with an
independent seat capacity and seat numbers per floor.

## Migration status

This branch contains the SvelteKit foundation, database model, sign-in and
registration flows, OAuth endpoints, and starter payment/file/assistant APIs.
It is not yet feature-equivalent to the existing Express API: existing admin,
student, attendance, finance, notices, notifications, and account-management
routes still need to be ported before switching the production Render service.
