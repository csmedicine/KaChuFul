# Judgment Live

Mobile-friendly hosted Judgment/Kachuful betting app backed by Supabase.

## What changed

- Replaced the local-only single-page scoreboard with a host/player web app.
- Added anonymous Supabase auth so each phone gets its own identity without account creation.
- Added realtime game rooms, private per-player bet submission, round reveal, scoring, and standings.

## Setup

1. Create a Supabase project.
2. In Supabase Auth, enable anonymous sign-ins.
3. Run the SQL in `supabase-schema.sql`.
4. Copy your project URL and publishable key into `supabase-config.js`.
5. Serve this folder with any static web server.

Example:

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173`.

## Secrets needed

- Supabase project URL
- Supabase publishable key (`sb_publishable_...`)

Do not use the secret key in the browser app.
