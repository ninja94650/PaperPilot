# PaperPilot backend

## Primary provider

Supabase project: `ueiwxomoirmncomzyudu` (Mumbai / `ap-south-1`).

The app uses Supabase Auth, Postgres metadata, and a private `documents` Storage bucket. The browser receives only the publishable key (`VITE_SUPABASE_PUBLISHABLE_KEY`); never add a service-role or secret key to client code or a `VITE_` variable.

When Supabase environment variables are not configured in the current environment, the app gracefully operates in **browser-first local mode** using IndexedDB (`PaperPilotWorkspaceDB`), `localStorage` draft metadata, and the local Express `/api/*` endpoints.

## Environment variables

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable (anon) key
- `NEON_DATABASE_URL` — Reserved for a future PostgreSQL fallback (server-side only)

## Schema

The migration in `supabase/migrations/20261124000000_paperpilot_workspace_foundation.sql` creates:
- `public.profiles`
- `public.documents`
- `public.processing_jobs`

All three tables enable Row Level Security (RLS) and scope rows to `auth.uid()`. The private `documents` Storage bucket enforces a 20 MB file limit, allowed MIME types (PDF, DOC/DOCX, PPT/PPTX, JPEG/PNG/WEBP), and scopes each object to the first path segment matching the signed-in user's UUID.

## API endpoints (`server.ts`)

- `GET /api/health` — Returns service name, version, processing mode, and backend configuration status.
- `GET /api/documents` — Lists workspace document metadata records.
- `POST /api/documents` — Creates/upserts validated document metadata.
- `DELETE /api/documents/:id` — Removes a document metadata record.
- `GET /api/jobs` — Lists recent processing job logs.
- `POST /api/jobs` — Logs a client/server processing job with validated tool name and status.
