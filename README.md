# SmartRecap

Your meetings. Your decisions. Your memory.

SmartRecap is a text-first AI meeting memory platform built with React, TypeScript, Vite, Tailwind CSS, Express, Drizzle ORM + PostgreSQL (Cloud SQL), and server-side Gemini AI (`gemini-helium`). There is no login page, no registration flow, and no Google Sign-In.

## Architecture: Anonymous Sessions + Private Cloud Storage

- **No login screen:** Opens directly into the SmartRecap Dashboard.
- **Anonymous HttpOnly sessions:** The server issues a cryptographically random 256-bit session cookie (`sr_session`, `HttpOnly`, `SameSite=None; Secure; Partitioned` over HTTPS) and stores only its SHA-256 hash in PostgreSQL (`anonymous_users.token_hash`).
- **Private per-user isolation:** Every meeting, decision, action item, and profile is linked via foreign key to `anonymous_users.id` and strictly scoped to the requesting session. Cascade deletion permanently erases all owned records.
- **Temporary draft recovery:** Unsaved editor drafts in **Create Meeting** are briefly cached in `localStorage` so refreshing does not lose work in progress.
- **Server-side AI safeguards:** `GEMINI_API_KEY` and database credentials stay strictly on the server. All mutating and AI endpoints enforce same-origin checks, `X-Requested-With: SmartRecap`, per-IP rate limiting, explicit AI consent, and stateless Gemini processing (`store: false`).

## Environment Variables

Configure these server-side environment variables:

- `GEMINI_API_KEY` — Gemini API key (server-only).
- `SQL_HOST` — PostgreSQL host or Cloud SQL Unix socket directory.
- `SQL_USER` — PostgreSQL application username.
- `SQL_PASSWORD` — PostgreSQL application password.
- `SQL_DB_NAME` — PostgreSQL database name.
- `SQL_SSL` — Optional; set to `"true"` for external managed PostgreSQL over TLS (e.g., Supabase Postgres, Neon).
- `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` — Required only when pushing schema changes via `drizzle-kit`.
- `APP_URL` / `ALLOWED_ORIGINS` — Optional allowed origins for mutating API requests.

## External Deployment Note (Vercel)

Inside AI Studio, SmartRecap connects to the provisioned Cloud SQL for PostgreSQL instance over a local Unix socket (`/app/cloudsql/...`). External hosts such as Vercel cannot reach that internal Unix socket directly. To deploy the full backend externally with persistent cloud storage, point `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` (with `SQL_SSL="true"`) to an external PostgreSQL database (such as Supabase Postgres, Neon, or a public Cloud SQL host), push the schema with Drizzle (`src/db/schema.ts`), and deploy the Express server (`npm run build && npm start`).

## Local Development

```bash
npm install
npm run dev
```

Runs the Express + Vite server on `http://localhost:3000`.
