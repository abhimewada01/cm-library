# Third-party and privacy review

Reviewed 20 November 2026 for the Expo app and Express/SQLite API.

## Runtime SDKs in use

- Expo / React Native: app runtime and device integration.
- Expo Camera: reads the library entrance attendance QR after the student opens Scan.
- Expo Notifications: requests device permission and delivers configured library/admin alerts.
- Expo Secure Store: keeps sign-in/session tokens on supported native platforms.
- Expo Print / Sharing: prepares and shares admin attendance/report PDFs.
- React Navigation, React Native Paper and Lucide: navigation, interface controls and bundled vector icons.

The unused Supabase client, URL polyfill and screen-brightness package were removed. The Supabase SQL migration is not the active application data path; the current API uses the configured Express/SQLite service. No advertising, analytics, location-tracking or review SDK is configured. Browser storage is used for essential sign-in and preferences only. The app currently sends no email; library reminders use in-app notices and optional configured WhatsApp/push channels.

## Collection and interface checks

- Student registration asks only for name, mobile, library and PIN. It does not ask for birth date or precise location. Camera access is only used by the QR scanner.
- Registration records privacy/terms acknowledgement and a self-attested age/guardian confirmation with policy version and timestamp. The age checkbox does not independently verify a guardian; the library must verify authorization where required.
- Student deletion requests are recorded and sent to the library administrator for identity verification and review. Fee/security records may need a documented retention period before deletion or anonymization.
- No user reviews or third-party ratings are shown. Fee amounts are entered by the library; the app does not process a payment or add a platform surcharge.
- The changed policy and consent controls use text labels, keyboard-operable buttons, checkbox roles/states and the app theme’s dark text on light surfaces. Existing screens still need an end-to-end accessibility review with assistive technology before a public accessibility claim is made.
- Contrast spot-checks against the light theme: body text `#35251F` on `#FFF9F6` is 14.02:1; muted text `#6D5A51` on `#FFF9F6` is 6.23:1; primary button `#5A321F` on white is 10.99:1. These exceed the WCAG AA 4.5:1 normal-text benchmark for the checked pairs; dark theme and every screen/state still need a full review.
- The app uses system fonts and bundled icon vectors in these screens; no remote font or stock image was added.

## Owner follow-up before public launch

The platform operator’s legal name, postal address, privacy contact and jurisdiction-specific retention schedule were not supplied, so the in-app policy identifies this as missing rather than inventing it. A parent/guardian authorization verification process, deletion completion workflow, current hosting/backup processor list and accessibility audit should be confirmed by the operator. Add an email unsubscribe mechanism if the product begins sending marketing email.
