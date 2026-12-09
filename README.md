<div align="center">

<img src="frontend/public/brand/heyme-logo.png" alt="HeyMe" height="80" />

### Oh hey, that's me!

**Find your event photos fast.** Take three quick selfies and get every photo you're in — group shots included. Your photos stay in the organizer's Google Drive; HeyMe never keeps them.

_A product by **[ITADAKI 17](https://www.itadaki17.tech)**._

</div>

---

Clubs, colleges and communities dump hundreds of event photos into a Google Drive folder and share the link. Nobody scrolls through 800 pictures to find the six they're in. **HeyMe** sits in front of that folder: a participant opens a link, takes three live selfies, and gets back only the photos containing their face.

- **Participants** need no account — just the event link.
- **Organizers** connect a Drive folder, process the photos, and share a link + QR.
- **Original photos never leave Drive.** Only temporary face *measurements* are stored, and they expire with the event.
- Runs on **free tiers only** (₹0/month target), because the heavy face processing happens in the organizer's own browser.

---

## How it works

```
ORGANIZER                                   PARTICIPANT (no account)
  │                                            │
  ├─ Create event                              ├─ Open the shared link  /e/:token
  ├─ Connect a Google Drive folder             ├─ Accept the privacy notice
  ├─ Process photos  ──┐                        ├─ Take 3 live selfies (front/left/right)
  │   (runs in the     │  face vectors          ├─ Search  ──┐
  │    organizer's     ▼                         │            ▼
  │    own browser) → Supabase (pgvector) ◀──────┼── compare selfies vs THIS event only
  ├─ Publish → link + QR                         └─ See & download matching photos
  └─ Manage / extend / delete                       (private session, ~2h, then gone)
```

### Face matching
Each event photo is run through face **detection (SCRFD)** → **alignment** → **embedding (ArcFace / MobileFaceNet)**, producing a 512-dimension vector per face. A participant's three selfies produce three query vectors, compared by **cosine similarity** against that one event's vectors. Results rank by how many of the three selfies agree — three angles find more of you *and* avoid matching the wrong person. Confidence scores never reach the browser; you just see photos.

### Browser-based indexing
The processing-heavy step runs **in the organizer's browser** (via `onnxruntime-web`), not on the server. This is what keeps HeyMe both **fast** (uses the organizer's real CPU) and **free** (the 0.1-CPU free server never does the heavy work). Participant selfies are still embedded server-side. Both sides use the same model, so the vectors are compatible.

---

## Architecture

| Layer | Choice | Where |
|---|---|---|
| Frontend | React 19, Vite, Tailwind v4 | Render static site → `heyme.itadaki17.tech` |
| Backend | Node, Express 5 | Render web service → `heyme-api.itadaki17.tech` |
| Database + Auth | Supabase (Postgres, RLS, **pgvector**, Google OAuth, pg_cron) | Supabase free tier |
| Photo storage | Organizer's **Google Drive** (read-only) | — |
| Face models | SCRFD + ArcFace / MobileFaceNet (InsightFace), ONNX | organizer's browser (index) + backend (selfie search) |

- **Multi-tenant** — organizations, events and members, isolated by Postgres **Row-Level Security** plus server-side authorization.
- **No Docker, no paid services, no Cloudflare.** Native Node on Render.
- **Scheduled cleanup** via Supabase `pg_cron` deletes expired search sessions and event face-indexes — independent of the server being awake.

```
backend/
  src/
    routes/     auth, participant (public /e/:token), photos, admin (organizer), platform (super-admin)
    services/   googleDrive, faceRecognition, matching, eventIndexer
    db/         supabase, heyme (data layer over heyme_ tables)
    middleware/ auth, upload, rateLimit, securityHeaders, errorHandler
  scripts/      models:download, index-event (local indexer), test:*
frontend/
  src/
    pages/      LandingPage, EventLinkPage (/e/:token), ResultsPage, LoginPage, AdminPage (organizer), PlatformPage (super-admin), Help, Privacy
    lib/        face.js (in-browser pipeline), indexer.js
    components/ ui.jsx (buttons, icons, doodles), CameraCapture
supabase/
  migrations/   0001–0006 (schema, RLS, pgvector, retention, participant links)  +  apply_all.sql
docs/           system design, database schema, deployment, privacy, threat notes, status
```

---

## Running locally

Requires **Node 22+**, a Supabase project, and a Google Drive service account.

```bash
git clone https://github.com/Vann781/heyme.git
cd heyme
npm run install:all
npm run models:download                 # ONNX face models, once

cp backend/.env.example backend/.env    # fill in Supabase + Google (see docs/DEPLOYMENT.md)
cp frontend/.env.example frontend/.env  # VITE_SUPABASE_URL + anon key

# Apply the database schema: paste supabase/apply_all.sql into the Supabase SQL editor
npm run dev:backend                     # http://localhost:5000
npm run dev:frontend                    # http://localhost:5173
npm test                                # backend test suite
```

**Local indexer** (process an event on your own machine instead of the free server):

```bash
npm run index -- --list                 # list events + ids
npm run index -- "My Event"             # index locally (much faster than the 0.1-CPU server)
```

See **[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)** for Supabase, Google OAuth, Drive, Render and DNS setup, and **[`docs/`](docs/)** for the full system design, database schema, and privacy/retention policy.

---

## Privacy

- **Selfies are never stored** — they exist in memory for one search, then are discarded.
- **Original photos are never copied** — they stay in the organizer's Drive; a matched photo is streamed to the one participant whose search found it, and only until that session expires.
- **Event face indexes are temporary** biometric records, deleted automatically when the event expires or is deleted.
- **No participant accounts, no search history, no cross-event tracking.**
- The **super-admin** has operational controls (suspend an org, emergency switches, aggregate stats) but **never** sees participant photos or raw face data.

Original photographs remain in the organizer's Google Drive. Images are temporarily processed for authorized photo discovery and delivery. See [`docs/PRIVACY_AND_RETENTION.md`](docs/PRIVACY_AND_RETENTION.md).

---

## Status & known limits

- Face-recognition **model weights are non-commercial/research-licensed** — fine for a controlled pilot; a permissive model (or written rights) is needed before a fully public biometric launch.
- **Identity assurance is lightweight** (live-capture + consent + rate limits), not anti-spoof liveness. Automated biometric search is kept to controlled use.
- The **browser-indexing → search loop** is built and needs live confirmation on real people-photos.
- **WhatsApp-compressed photos** and very small faces in large group shots may not match.

---

## Licence

MIT — see [LICENSE](LICENSE). Model weights are licensed separately by their authors.

<div align="center">

A product by **[ITADAKI 17](https://www.itadaki17.tech)** · Questions or removal requests → [itadaki17.tech](https://www.itadaki17.tech)

</div>
