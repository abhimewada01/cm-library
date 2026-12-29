# CM Library — Google Play publishing handoff

## Release identity

- App name: **CM Library**
- Android application ID: **com.cmlibrary.mobile**
- Expo slug: `cm-library-native`
- Current app version: **1.0.0** (`app.json`)
- Android version code: **not explicitly configured**; set/increment `android.versionCode` for each Play upload.
- Release channel API: `https://cm-library.onrender.com/v1` (confirm that Render production has the matching release and required secrets).
- A signed release AAB is **not included**. EAS account access/network and a production signing credential check are still required.

## Store listing copy

### Short description

Manage library memberships, seats, attendance and fee records with CM Library.

### Full description

CM Library helps students and library teams manage everyday library access in one connected app.

Students can:
- Find an approved library and request membership.
- View their library, assigned seat, notices and fee information.
- Scan the library attendance QR code to check in and review attendance.
- Receive account and library updates.

Library administrators can:
- Review student membership requests and assign seats or half-day bookings.
- Manage member details, attendance, fee records and expenses.
- Share notices, review payment submissions and view monthly summaries.
- Export library reports.

Library access and membership approval are managed by each participating library. Account registration and use require an internet connection. Some features are available only after a library administrator approves an account.

## Store assets prepared

- `app-icon-512.png`: resized from the app's configured 1024×1024 icon.
- `feature-graphic-1024x500.png`: Play listing feature graphic.
- Phone screenshots: **not prepared**. Capture 4–6 genuine screenshots from a release build on a phone or emulator; do not use marketing mockups as screenshots.

## Privacy and Data Safety draft

Use this as a declaration worksheet and reconcile it with the exact production build, SDK behavior, and provider configuration before submitting.

### Data types the app/backend handles

- **Personal info:** name, mobile number, username, optional email; password/PIN verifier hashes (never disclose hashes as plaintext collection).
- **Account and app activity:** role, library membership, seat assignment, attendance/check-in/out, notices, fee/payment records, expense records for administrators, and account/security events.
- **User-generated content:** library notices and notes; students can submit fee-payment receipt images through the app.
- **Device or other IDs:** Expo push notification token when a user enables/uses push notifications.
- **Payment info:** library subscription checkout is implemented on the web with Razorpay; app/backend creates and verifies subscription orders and receives Razorpay payment identifiers/status. Confirm the current Android build does not embed or open this checkout before answering the Play form.

### Service providers / sharing to disclose and verify

- Render hosts the production service and database filesystem (confirm current persistence setup and retention).
- Razorpay processes web subscription payments and returns transaction identifiers/status.
- Supabase Auth handles password-reset email/account flow if configured in production.
- Expo push services process push tokens/notifications when enabled.
- WhatsApp Business Cloud API may receive phone number and reminder/receipt content if optional WhatsApp messaging is configured.

No ad or analytics SDK is declared in the inspected package manifest. Confirm final transitive SDK inventory before the Data Safety submission. Provider processing for app functionality is not necessarily “sharing” under every Play form question; answer based on the actual contracts and SDK behavior.

### Security and user controls

- Passwords/PINs are stored as bcrypt hashes by the API.
- The app uses TLS for production API traffic and SecureStore for native auth tokens.
- Users can request correction/deletion through their library administrator; the privacy page explains retention and deletion handling.
- Avoid claiming encryption at rest, automatic deletion, or complete user deletion unless verified for the deployed database/backups.

Privacy policy URL: **https://cm-library.onrender.com/privacy/** (open and verify it publicly before submission). The current policy says the platform's legal operating entity and postal address have not been supplied; fill those in before public release.

## Permissions and purposes

- **Camera:** scan library attendance QR codes. Configured explicitly in `app.json` as `CAMERA` with the prompt “Allow CM Library to scan attendance QR codes.”
- **Notifications:** the app includes `expo-notifications` and can register push notifications. Verify the generated Android manifest and notification prompt/behavior for this exact build; Android 13+ notification access is user-controlled.
- **Photo/media picker:** `expo-image-picker` is installed for fee receipt upload. The system picker should be used; inspect the merged manifest to verify no broad photo/video permission is requested.
- No location, contacts, microphone, or phone permission is intentionally configured in `app.json`. Verify the final merged manifest because Expo plugins can add permissions.

## Target audience and content rating

- Product roles include library administrators and students. Registration has a guardian-authorization acknowledgement, so minors may use the service.
- Complete Google Play's target audience questionnaire truthfully; do not select “children” or exclude minors without the operator confirming the actual audience and applicable child-directed requirements.
- Complete the IARC content rating questionnaire in Play Console. Expected content is a utility/library management service, but the rating must come from the official questionnaire.
- If any age group under 13 is included or targeted, verify Families policy, consent, SDK, and data handling requirements before publishing.

## Play review access

- Provide a dedicated, working reviewer account with a library that has approved data and representative screens. Do not provide the Super Admin account.
- Credentials are **not included** in this file. Create a review-only account in production, test it, and add its username/password plus any navigation instructions in Play Console > App access. Do not commit the password to source control.

## Signing and source code

- The source repository is the release source; exclude `.env`, keys, debug logs, and database files.
- AAB signing: use the existing EAS/Expo Android production credential or configure an Android upload key. Back up the keystore and passwords securely. Never commit signing credentials.
- EAS CLI is installed locally, but `eas whoami` could not reach Expo's API in this environment, so account ownership and credentials are unverified.
- Configure an EAS production profile and a monotonically increasing Android `versionCode`, build an AAB, then verify the signed artifact and install/test it before upload.

## Release readiness

**Not certified production-ready.** The AAB, screenshots, reviewer account, version code, final manifest, production service persistence, privacy operator details, and verified end-to-end Razorpay behavior remain to be completed. Do not state Play policy compliance as confirmed until these checks and the Play Console declarations are complete.
