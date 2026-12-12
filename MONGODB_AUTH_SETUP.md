# MongoDB authentication setup

The API uses MongoDB's `auth_credentials` collection for login identifiers (username, mobile, email), role, and password/PIN hashes when `MONGODB_URI` is set. SQLite continues to hold account profiles, roles, library records, and memberships. Existing local users are copied into MongoDB on the first connection; existing Mongo password hashes are preserved.

## Local development

1. Create a MongoDB Atlas database and allow the development machine's IP in the Atlas network access list.
2. Put the Atlas driver connection URI in the server-only `.env` file as `MONGODB_URI=...`; set `MONGODB_DB=cm_library`.
3. Restart `npm run web:local` so the API reconnects and migrates current local password hashes.
4. Open `/v1/health`; `authenticationStore` should say `mongodb`.

Never put the URI in an `EXPO_PUBLIC_*` variable, browser code, or a committed file.

## Render deployment

Add `MONGODB_URI` as a secret environment variable in the existing Render service and set `MONGODB_DB` to `cm_library`. Deploy the updated code, then check `/v1/health` for `authenticationStore: mongodb`.

This change moves authentication hashes only. The rest of the application still uses SQLite, so it does not make library, attendance, or profile data durable on a host with an ephemeral filesystem.
