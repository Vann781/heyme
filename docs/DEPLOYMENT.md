# Deploying MeriTasveer

This is the step-by-step guide for the owner to stand up MeriTasveer on the
final architecture. Nothing here provisions anything automatically — you apply
each step and paste the resulting secrets into Render.

## Architecture at a glance

| Piece | Where | URL |
|---|---|---|
| Frontend (React + Vite) | Render **Static Site** | `https://photos.itadaki17.tech` |
| Backend (Node + Express) | Render **Web Service**, native Node runtime (no Docker) | `https://photos-api.itadaki17.tech` |
| Database | **Supabase Postgres** (pgvector where justified) | — |
| Auth | **Supabase Auth + Google OAuth** | — |
| Original photos | Organizer-owned Google Drive (read-only) | — |
| Heavy indexing | Organizer's **local machine** (separate utility) | — |

Cost target is **₹0**. Everything here fits Render's and Supabase's free tiers.
Never enable a paid Render plan and never attach a persistent disk.

### Free-tier realities to design around
- **512 MB RAM, limited CPU.** The face models are memory-heavy (see the model
  caveat below).
- **Cold starts.** A free web service sleeps after ~15 minutes idle; the next
  request waits for the container to wake **and** for the models to load (tens
  of seconds). This is expected.
- **Ephemeral filesystem.** No persistent disk. The database and all indexing
  progress live in **Supabase**, never on Render's local disk. Downloaded
  models sit on the ephemeral disk and are re-fetched on every deploy — that is
  fine, nothing stateful depends on them.
- **Monthly quotas** on bandwidth and build minutes.

---

## Step 0 — DNS prerequisite

You own `itadaki17.tech`. The frontend and backend are different **origins** but
the **same site** (shared registrable domain `itadaki17.tech`). That shared
parent domain is what makes the cross-subdomain login cookie work (Step 6).

---

## Step 1 — Supabase project + migrations

1. Create a free Supabase project. Pick a region close to Render's `singapore`.
2. Save the connection details (Project Settings -> Database and -> API):
   - `SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `SUPABASE_ANON_KEY` (public, frontend-safe)
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only — **never** send to the browser)
   - `DATABASE_URL` = the **pooled** connection string (Connection Pooling,
     port `6543`). The pooler matters on free Render: cold starts otherwise
     churn direct connections.
3. Run the schema migrations from `supabase/migrations/`.
   > The SQL in `supabase/migrations/` is owned by **another workstream**. This
   > guide only references it. Apply it with the Supabase CLI
   > (`supabase db push`) or by pasting each migration into the SQL editor in
   > order. Multi-tenant isolation relies on **Postgres RLS + server-side
   > authorization**; enable pgvector only where a migration asks for it.

> **Blocker:** `backend/src/config.js` currently treats `DATABASE_URL` as a
> SQLite file path. The SQLite→Postgres swap (DB driver + queries) is a separate
> workstream and must land before the backend can talk to Supabase. See
> "Known blockers".

---

## Step 2 — Google OAuth client

In Google Cloud Console -> APIs & Services -> Credentials, create an **OAuth
2.0 Client ID** (type: Web application):

- **Authorized JavaScript origin:** `https://photos.itadaki17.tech`
- **Authorized redirect URI:** `https://photos-api.itadaki17.tech/api/auth/google/callback`

Copy the Client ID and Client Secret → `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`. Set `GOOGLE_REDIRECT_URI` to the exact redirect URI
above.

> If authentication is handled by **Supabase Auth's** Google provider rather
> than the app's own callback, the redirect URI becomes the Supabase callback
> (`https://<project-ref>.supabase.co/auth/v1/callback`) and you register the
> same client there. See "Known blockers" — the app ships its own OAuth callback
> today, so the exact URL above is what the current code expects.

---

## Step 3 — Google Drive service account

Full organizer-facing steps are in [`GOOGLE_DRIVE_SETUP.md`](./GOOGLE_DRIVE_SETUP.md).
Summary for the deploy:

1. Create a service account in the same Google Cloud project; enable the Drive
   API; download a JSON key.
2. Because Render has no file upload, paste the **entire** JSON key as a single
   line into `GOOGLE_SERVICE_ACCOUNT_JSON`.
3. Set `GOOGLE_DRIVE_ROOT_FOLDER_ID` to the parent folder that holds one
   subfolder per event. Organizers share each event folder with the service
   account email as **Viewer** — never public, never whole-Drive access.

---

## Step 4 — Deploy from the blueprint (`render.yaml`)

The repo's `render.yaml` defines both services:

- `meritasveer-api` — web service, `runtime: node`, `plan: free`,
  build `npm run install:all && npm run models:download`, start `npm start`,
  health check `/api/health`.
- `meritasveer` — static site, build `npm run install:all && npm run build:frontend`,
  publish `frontend/dist`, SPA fallback rewrite to `/index.html`.

1. In Render: **New → Blueprint**, point it at this repo. Render reads
   `render.yaml` and creates both services.
2. Fill in every `sync: false` secret when prompted (Step 1–3 values). The
   values declared inline (origins, redirect URI, `FACE_MODEL=small`, etc.) are
   applied automatically. `SESSION_SECRET` is generated by Render.
3. First build downloads the models (~190 MB) — expect a slow first build.

### Environment variables (API service)

| Variable | Source | Notes |
|---|---|---|
| `NODE_ENV` | inline `production` | |
| `SERVE_FRONTEND` | inline `false` | frontend is its own site |
| `CORS_ORIGIN` | inline | `https://photos.itadaki17.tech`, explicit, never `*` |
| `FRONTEND_URL` | inline | same; post-login landing |
| `COOKIE_SAMESITE` | inline `lax` | correct cross-subdomain same-site |
| `COOKIE_DOMAIN` | inline `.itadaki17.tech` | **needs code follow-up** (Step 6) |
| `DATABASE_URL` | Step 1 | Supabase pooled Postgres string |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Step 1 | service-role server-only |
| `GOOGLE_REDIRECT_URI` | inline | exact callback URL |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Step 2 | |
| `GOOGLE_DRIVE_ROOT_FOLDER_ID` / `GOOGLE_SERVICE_ACCOUNT_JSON` | Step 3 | |
| `ADMIN_EMAILS` | Step 9 | super-admin bootstrap |
| `FACE_MODEL` | inline `small` | see model caveat |
| `FACE_MATCH_THRESHOLD` | inline `0.40` | recalibrate if model changes |
| `SEARCH_SESSION_TTL_MINUTES` | inline `120` | |
| `SESSION_SECRET` | Render-generated | rotating it logs everyone out |
| `TURNSTILE_SECRET_KEY` | Step 7 | placeholder, not wired yet |

Static site: `VITE_API_URL=https://photos-api.itadaki17.tech` (baked in at
build time — rebuild if you change it).

### Model size vs 512 MB — read before trusting the defaults

Measured peak RSS with the **large** model set:

| | RSS |
|---|---|
| Models loaded | 351 MB |
| Running a search | ~498 MB |
| Indexing a 12 MP photo | 685 MB |

A search with the large set sits a hair under the 512 MB cap and **will be
OOM-killed** under any concurrency. Indexing (685 MB) does not run on Render at
all — it runs on the organizer's local machine. The blueprint therefore sets
`FACE_MODEL=small`. The small set is roughly a tenth of the size but was
measurably worse on our test photos (it once ranked two wrong people above the
correct match), so **verify accuracy on your own event** and recalibrate
`FACE_MATCH_THRESHOLD` (`npm run calibrate`). If small is not good enough, move
inference to the organizer-local utility rather than paying for a bigger Render
plan. **Do not assume `large` fits the free tier.**

---

## Step 5 — Custom subdomains + HTTPS

In each Render service → Settings → Custom Domains:

| Service | Add domain | DNS record on itadaki17.tech |
|---|---|---|
| `meritasveer` (static) | `photos.itadaki17.tech` | `CNAME photos → <static-site>.onrender.com` |
| `meritasveer-api` (web) | `photos-api.itadaki17.tech` | `CNAME photos-api → <web-service>.onrender.com` |

Use the exact target Render shows for each service. Render issues free
Let's Encrypt certificates automatically once the CNAMEs resolve. **HTTPS is
mandatory**: the browser will not open a camera on a plain `http://` page, and a
`Secure` cookie is only sent over HTTPS.

---

## Step 6 — Cross-subdomain cookie + CORS (get this exactly right)

`photos.itadaki17.tech` and `photos-api.itadaki17.tech` are different origins
but the **same site**. A `SameSite=Lax` cookie **is** sent on cross-origin
*same-site* requests, so the frontend can call the API directly and the httpOnly
login cookie still rides along. Required setup:

- Cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, **`Domain=.itadaki17.tech`**.
  The `Domain` attribute is what lets a cookie set by `photos-api` be sent on
  requests from pages on `photos`.
- CORS on the API: `credentials: true` with an **explicit** allowed origin of
  `https://photos.itadaki17.tech` (never `*` — browsers reject `*` with
  credentials).
- HTTPS everywhere (Step 5).

**Required code follow-up (do NOT skip):**
`backend/src/utils/session.js` → `cookieOptions()` does not set `domain` today,
so the cookie is host-only on `photos-api` and the `COOKIE_DOMAIN` env var is
ignored. Add a `domain` field driven by a new `COOKIE_DOMAIN` config value
(read it in `config.js`, apply it in `cookieOptions()` only when set, so
localhost stays host-only). CORS itself already does the right thing:
`backend/src/app.js` uses `cors({ origin: config.corsOrigin, credentials: true })`,
so setting `CORS_ORIGIN` is enough on the CORS side — no code change there.

> These `.js` edits are owned by the backend workstream; this guide only flags
> them. Until the `domain` change lands, verify whether sign-in actually works
> cross-subdomain before go-live (it may work host-only in some browsers but is
> not guaranteed).

---

## Step 7 — Turnstile (anti-abuse) placeholder

Cloudflare Turnstile is intended to gate selfie search / sign-in against abuse.
It is **not wired into the code yet**. When it is:

- Create a Turnstile widget (free) for `photos.itadaki17.tech`.
- Frontend gets the site key (public); backend gets `TURNSTILE_SECRET_KEY`
  (already declared `sync: false` in `render.yaml`).
- Backend must verify the token server-side before running a search.

Leave `TURNSTILE_SECRET_KEY` unset until the verification code exists.

---

## Step 8 — Scheduled DB cleanup (must not depend on Render)

Expired search sessions and their photo-access rows need periodic cleanup. A
free Render service **sleeps**, so you cannot rely on an in-process timer or a
cron that hits the backend while it is asleep. Two options:

### Recommended: Supabase `pg_cron`
Runs inside Postgres, independent of Render's sleep state, ₹0.

```sql
-- one-time
create extension if not exists pg_cron;

-- every 15 minutes: delete expired search sessions
-- (final SQL is owned by the DB workstream; adjust table/column names)
select cron.schedule(
  'cleanup-expired-searches',
  '*/15 * * * *',
  $$ delete from search_sessions where expires_at < now() $$
);
```

### Alternative: GitHub Actions hitting a secured endpoint
Use only if pg_cron is unavailable. Add a token-protected admin cleanup endpoint
on the backend, then schedule a workflow:

```yaml
# .github/workflows/cleanup.yml
on:
  schedule:
    - cron: "*/30 * * * *"   # note: the service may be asleep; the request wakes it (cold start)
jobs:
  cleanup:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -fsS -X POST https://photos-api.itadaki17.tech/api/admin/cleanup \
            -H "Authorization: Bearer ${{ secrets.CLEANUP_TOKEN }}"
```

**Prefer pg_cron** — it does not depend on the backend being awake and does not
spend a cold start on every run.

---

## Step 9 — Super-admin bootstrap

The first organizer(s) are granted access via `ADMIN_EMAILS` (comma-separated,
lowercase). Set it to the owner's Google account email before first login:

```
ADMIN_EMAILS=owner@example.com
```

> Placeholder: if the final model promotes admins via a Postgres `role` column +
> RLS instead of this env list, bootstrap the first row in a migration/seed
> (owned by the DB workstream) and keep `ADMIN_EMAILS` as the break-glass path.

---

## Step 10 — Smoke tests

After both services are live and green:

1. `curl https://photos-api.itadaki17.tech/api/health` → healthy response.
2. Open `https://photos.itadaki17.tech` → app shell loads over HTTPS.
3. Sign in with Google → lands back on `photos.itadaki17.tech` signed in.
   In DevTools → Application → Cookies, confirm the `eps_session` cookie shows
   `Domain=.itadaki17.tech`, `Secure`, `SameSite=Lax`, `HttpOnly`.
4. In the Network tab, an API call to `photos-api.itadaki17.tech` sends the
   cookie and returns 200 (not a CORS error, not 401).
5. As an organizer, open an event with an indexed folder; run a selfie search;
   confirm matched photos load and expire after the TTL.
6. Watch memory in Render's metrics during a search — it must stay under
   512 MB. If it spikes near the cap, you are on `large`; switch to `small`.

---

## Step 11 — Rollback

- **Fast:** Render dashboard → the service → **Deploys** → pick the last known-
  good deploy → **Rollback**. Applies to each service independently.
- **Config-only regressions:** revert the env var in the dashboard and
  redeploy; no code change needed.
- **Code regressions:** `git revert` the offending commit and push — Render
  auto-deploys the revert.
- **DB migrations are forward-only.** A bad migration is not rolled back by a
  Render rollback; coordinate with the DB workstream for a down-migration. Take
  a Supabase backup before applying migrations in production.

---

## Known blockers

1. **Cookie `Domain` not set in code (REQUIRED).** `backend/src/utils/session.js`
   `cookieOptions()` sets no `domain`; `COOKIE_DOMAIN` is currently ignored. Add
   it (env-driven) or cross-subdomain sign-in is not guaranteed. Code task,
   backend workstream.
2. **`DATABASE_URL` is still a SQLite path in code.** `config.js` resolves it as
   a file. The SQLite→Supabase-Postgres migration (driver + queries + RLS) must
   land before the API can use Supabase. DB workstream.
3. **Supabase env not read yet.** `SUPABASE_URL` / `SUPABASE_ANON_KEY` /
   `SUPABASE_SERVICE_ROLE_KEY` are declared but `config.js` does not read them.
   Auth/DB workstream.
4. **Auth model reconciliation.** The app ships its own Google OAuth callback
   (`/api/auth/google/callback`) and signs its own httpOnly cookie. The target
   is **Supabase Auth + Google OAuth**. Decide whether Supabase Auth replaces
   the custom flow (changes the redirect URI to the Supabase callback) or wraps
   it. The exact callback URL in Step 2 matches the *current* code.
5. **Model size vs 512 MB (caveat/blocker).** `large` ~498 MB during a search is
   too close to the cap for the free tier; blueprint defaults to `small`. Verify
   accuracy; otherwise run inference on the organizer-local utility. No paid
   plan.
6. **Turnstile not wired.** `TURNSTILE_SECRET_KEY` is a placeholder; server-side
   verification code does not exist yet.
7. **Cleanup needs an artifact.** pg_cron needs the cleanup SQL (DB workstream);
   the GitHub Actions alternative needs a token-secured admin cleanup endpoint
   (backend workstream).
8. **CORS is single-origin only.** Correct for production, but means preview /
   staging frontends on other origins will be blocked unless `CORS_ORIGIN` is
   widened (keep it explicit — never `*` with credentials).
