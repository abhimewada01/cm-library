# CM Library · Expo app and API

The mobile app is a native React Native + TypeScript application. It uses Expo,
React Navigation, React Native Paper, Expo Camera, Lucide icons and SecureStore.
It does not render the legacy browser app in a WebView.

## Run on an Android phone with Expo Go

1. Connect the computer and phone to the same Wi-Fi.
2. In one terminal run `npm run api` to start the API on port 4000.
3. In a second terminal run `npm start` and scan the terminal QR code in Expo
   Go. If needed, open `exp://192.168.1.12:8081` in Expo Go (replace the IP if
   your computer's Wi-Fi address changes).

## Fast browser preview

The Expo development server compiles modules on demand. For a local browser
preview, run `npm run web:build` once after code changes, then `npm run web:local`.
This starts the API and website preview in one terminal. Open
**http://127.0.0.1:8084** and keep the terminal open. Its hashed JavaScript
assets are gzip-compressed and cached; the API remains available separately
under `http://localhost:4000/v1`. The combined API server serves the public
website at `http://localhost:4000/` and the web app at
`http://localhost:4000/app`; API data is served under `/v1`.

The website home is served at `/`. Its pages use the same cream, brown and rose
palette as the native app and list live approved library details. Public pages
are `/libraries/`, `/about/`, `/contact/` and `/privacy/`. `/login` and `/signup`
open the existing web app authentication screens; `/app` opens the full web app
including the existing student and library administrator features. Those web
screens and public library cards use the same API and account records as the
mobile app. Native screens and feature flows are unchanged.

The combined API server serves these paths from `web-build/`. For production,
build the Expo web export, set `EXPO_PUBLIC_API_BASE_URL` to the production
HTTPS API origin (for example `https://example.com/v1`), and deploy the web
export and API under the same HTTPS domain. Replace the example domain and add
the platform operator's real contact details on the Contact and Privacy pages
before public launch.

The public privacy notice is a standalone static page at `/privacy/` (for
example, `http://localhost:4000/privacy/` after a web build). Expo copies the
`public/` directory into the web export, so deploy `web-build/` with the API or
with your static web host to publish that URL. Add the platform operator's
legal name, postal address and privacy contact to the notice before opening the
service to the public.

The public library directory is at `/libraries/` and lists approved libraries
with their location, total seats and active member count. Student registration
on web also shows these details when choosing a library. On the native app,
library selection remains the existing compact list. The directory loads live
data from `/v1/libraries/active`, so serve the web export and API under the
same origin, or configure a same-origin API proxy when hosting them separately.

The local `.env` configures the phone app to call
`http://192.168.1.12:4000/v1`. Both services need to stay running. Allow Node.js
through Windows Firewall on your private Wi-Fi network if Android cannot reach
the API. Local HTTP is for development on your LAN; deploy behind HTTPS before
using it outside your private network.

Expo SDK 58 / React Native 0.88 need Node.js 22.13 or newer; the Expo scripts
select Node 22. The API uses Node.js, Python 3 (standard-library SQLite bridge),
and a local SQLite database at `server/data/library.sqlite`. Keep `.env` and
`server/data/` private; they contain signing secrets and account records.

## Supabase project setup (migration in progress)

The Supabase project for CM Library is `gormwrvxstkgavupangf`. The repository
contains a first PostgreSQL schema migration at
`supabase/migrations/20261115000100_cm_library_core.sql`, including tenant-scoped
RLS policies, a private Storage bucket, and Super Admin-only backup metadata.

To apply the schema, install the Supabase CLI, authenticate with `supabase login`,
then run `supabase link --project-ref gormwrvxstkgavupangf` and
`supabase db push`. Review the SQL migration and create a database backup before
applying it. Create the first Super Admin auth user in Supabase, then promote that
account by setting its `public.profiles.role` to `super_admin` from the SQL Editor.

Add the project URL and publishable key to your local `.env` using the
`EXPO_PUBLIC_SUPABASE_*` names in `.env.example`. Keep all `SUPABASE_SERVICE_ROLE_KEY`,
database passwords, off-site backup credentials, and encryption keys server-side;
never use them in `EXPO_PUBLIC_*` variables or commit them to GitHub.

This migration is a schema foundation only. The current Expo app and API still
authenticate and read/write application data through the existing Express/SQLite
backend. Do not switch production logins or claim that backups are active until
the Supabase data/auth adapter, separate off-site target, staging project, and
real restore verification are configured and exercised.

## Student fee payment proof and WhatsApp receipts

Admins can upload a library payment QR from Fees & expenses. Students see that QR
on their fee screen, upload a payment screenshot, and trigger an in-app alert for
the library admin. The admin reviews the screenshot and confirms or rejects it.
Confirming the screenshot records the fee and notifies the student in-app. Manually
recording a cash or offline payment also records the fee and attempts a WhatsApp
receipt for the student.

WhatsApp receipts require `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
and `WHATSAPP_PAYMENT_TEMPLATE_NAME` set on the API server. The named template must
be approved by Meta and contain four body variables in this order: student name,
amount, payment date, and library name. Without those settings, payments still
save and in-app alerts still work, but WhatsApp receipts are not sent.

Payment QR images and submitted screenshots are currently stored in the API's
SQLite database. This is suitable for the existing local server only. Before
deploying this flow to Vercel, move app records to Supabase Postgres and images to
a private Supabase Storage bucket; Vercel's temporary function filesystem cannot
provide durable storage.

## First Super Admin login

On the first API startup with an empty database, the server creates a Super
Admin account and prints a random one-time password in the API terminal. Save
it securely; the password is stored only as a bcrypt hash and is not displayed
again. Set `SUPERADMIN_USERNAME` and `SUPERADMIN_PASSWORD` in `.env` before the
first startup if you want to choose the initial credentials. Existing databases
are never reseeded or reset.

## Library onboarding

1. On the website, a library admin enters their login and library details and
   chooses Basic (₹500/month) or Plus (₹1,000/month).
2. Razorpay creates and verifies the payment on the server. A captured payment
   activates the admin login and saves `subscription_status`, `expiry_date`, and
   `library_id` with the shared library records. Failed or incomplete payments
   leave the application pending.
3. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and
   `RAZORPAY_WEBHOOK_SECRET` as server secrets. In the Razorpay dashboard, set
   the webhook URL to `https://<your-domain>/v1/payments/razorpay/webhook` and
   enable the `payment.captured` event. Never expose the key secret in a client
   build, and enable payment auto-capture so confirmed checkout payments reach
   the captured state used to grant subscription access.
4. Library admins sign in to the Android app with the same account. The app
   reads subscription status and expiry from the shared API/database and has no
   purchase flow. Expired subscriptions can still sign in to view their status;
   library management endpoints are paused. Renewals are available from the
   website admin dashboard.
5. A student registers against an approved library and stays pending until its
   admin approves the request, sets a seat, booking period and fee. The server then activates
   the student and issues a membership QR.
6. The library admin shows an attendance QR that refreshes every five minutes.
   Students scan it to check in or out. PIN reset requests are sent to the
   library admin queue.

## Library admin workspace

After approval, the admin gets a warm cream-and-brown dashboard with Dashboard,
Seat Map, Members, Attendance and Fees tabs; monthly Reports are inside Fees.
It includes searchable/sortable member
lists, direct member creation, pending student approvals and seat assignment,
fee payment records, expense entries, student notices/reminders, occupancy and
monthly totals. Reports can be exported as CSV. The library assistant answers
ID, member, fee and seat questions from live database metrics; it does not send
library data to an external AI provider.

### Half-day seat bookings

Each seat booking is `Full day`, `First half` or `Second half`. A full-day
booking reserves both periods; two different students can share a seat when
each takes a different half. Admins choose the period when adding a member or
approving a registration. The Seat Map shows both allocations, and the API
rejects overlapping bookings. Existing students keep their current assignment
as `Full day`. Monthly fees remain per-student values set by the admin.

### WhatsApp fee reminders

The Fees screen can send a private WhatsApp reminder to each active student
with a balance due for the selected month. Configure the server-only
`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and
`WHATSAPP_TEMPLATE_NAME` values in `.env`, then restart the API. The approved
WhatsApp Utility template must have four body variables in this order: student
name, amount due, fee month and library name. `WHATSAPP_TEMPLATE_LANGUAGE` and
`WHATSAPP_GRAPH_API_VERSION` can be set to match the template and Meta app.
Keep the access token out of Expo variables and client builds.

API routes are implemented in `server/index.mjs`; SQLite calls and schema live
in `server/sqlite_bridge.py` and `server/index.mjs`. The native client adapter is
in `src/api/libraryApi.ts`, with typed service contracts in
`src/api/contracts.ts`.

## Checks

```sh
npm run typecheck
npm run expo:doctor
npm run api:smoke
npm run api
```

`npm run api:smoke` covers Super Admin login, library approval and subscription
history, admin activation, student approval and seat assignment, membership QR,
attendance check-in/out, and PIN reset. It uses a temporary database and removes
it when complete.

## Legacy browser app

`npm run server` runs the older browser app at `http://localhost:8001`. Its
browser-localStorage records are separate from this mobile app and API; no
browser demo credentials are accepted by the API.

## Web first, then iOS and Mac users

This project already uses Expo + React Native + TypeScript, so one app UI can
target web, iOS and Android. Build and publish the web export first with
`npm run web:build`, then deploy `web-build/` and the Node API behind HTTPS on a
real domain. Keep the API and database on a persistent server; the local SQLite
database is for development and should not be deployed as an ephemeral file.
Set the production API URL in `EXPO_PUBLIC_API_BASE_URL` before building.

For iPhone/iPad, use an Apple Mac with Xcode for local iOS simulator/device
builds (`npm run ios`), or use Expo Application Services (EAS Build) to create
the iOS archive and distribute it through TestFlight and the App Store. Apple
signing and App Store Connect are required for public native distribution.
Mac users can use the deployed website in Safari and add it to the Dock; that
is the lowest-friction first release. A separate installable macOS desktop app
would need an additional macOS target and release pipeline, so treat it as a
later phase after confirming demand.
