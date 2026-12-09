# Free-Tier Limits and Quotas

**Product:** Event-based personal photo retrieval (facial recognition) — *A product by ITADAKI 17*.
**Posture:** Zero-budget — **Render free** + **Supabase free**, with photos staying in the organizer's **Google Drive**. Organizer-local indexing.
**Purpose:** Record the proposed per-org/per-event quotas, map them to the real free-tier ceilings of the providers, and define how quotas are enforced.
**Last reviewed:** 2026-12-09.

> **The quota numbers in §1 are STARTING PROPOSALS, not proven capacity.** They are defaults to protect the free tier, chosen before benchmarking. They must be **benchmarked** against real indexing/search load and the provider ceilings in §2, and revised. Treat them as configurable, not fixed.

---

## 1. Proposed quotas (STARTING PROPOSALS — to be benchmarked)

| Quota | Proposed default | Scope | Status |
|---|---|---|---|
| Active events | **2** | per organization | Proposal |
| Photos | **1,000** | per event | Proposal |
| Face records (embeddings) | **5,000** | per event | Proposal |
| Event availability | **15 days** | per event | Proposal (configurable per event) |
| Searches | **5 / day** | per participant | Proposal |
| Search session | **120 minutes** | per session | Proposal (matches retention TTL) |
| Platform active face records | **50,000** | whole platform | Proposal (safety ceiling) |

These are deliberately conservative to keep the platform inside the free tiers (§2). None has been load-tested. Re-derive them from: real embedding sizes, real Supabase row/size usage, real Render RAM behaviour under indexing, and real egress per search.

---

## 2. Provider free-tier ceilings (verified 2026-12-09)

### 2.1 Supabase — Free plan
Verified from the official pricing page (`supabase.com/pricing`, 2026-12-09):

| Limit | Value | Notes |
|---|---|---|
| Database size | **500 MB** per project | Shared CPU, 500 MB RAM |
| Egress (database) | **5 GB** | Plus **5 GB cached egress** |
| Monthly active users | **50,000** | Supabase Auth MAUs |
| File storage | **1 GB** | We store photos in Drive, not here — minimal use |
| Active projects | **2** | Org-wide constraint on us, not per end-user |
| Inactivity | **Paused after 1 week** of inactivity | Free projects auto-pause |

**What binds us:** the **500 MB database size** is the tightest constraint, because embeddings live in the database. A 512-d float32 embedding is ~2 KB raw (more with pgvector overhead + indexes). At the proposed 5,000 face records/event and 50,000 platform-wide, embeddings alone could approach a meaningful fraction of 500 MB once indexes and row overhead are counted — **this is exactly why the platform-wide 50,000 ceiling exists and why it must be benchmarked.** The **1-week auto-pause** also matters: a low-traffic deployment will pause and must cold-start.

> Note: an older (2025) third-party guide cited 10,000 MAU / 50 MB daily egress — **outdated**, contradicted by the current official page. Use the figures above.

### 2.2 Render — Free plan
Verified from the official free docs (`render.com/docs/free`, 2026-12-09):

| Limit | Value | Notes |
|---|---|---|
| RAM | **512 MB** | Free compute plan: 0.1 CPU / 512 MB RAM |
| CPU | **0.1 CPU** | Shared |
| Instance hours | **750 / month** per workspace | Spun-down services don't consume hours |
| Spin-down | **After 15 min** of no inbound traffic | Spin-up (cold start) takes ~1 minute |
| Outbound bandwidth | **Not a published fixed free number** | Counts against the workspace's monthly included outbound bandwidth; overage is billed, or free services suspended if no payment method |
| Free Postgres expiry | **30 days** after creation | +14-day grace before deletion (we use Supabase for Postgres, so this is informational) |

**What binds us:**
- **512 MB RAM is below the app's measured peaks** — `CURRENT_SYSTEM_AUDIT.md` §4 records 685 MB while indexing a 12 MP photo. **A 512 MB Render instance will OOM during in-process indexing.** This is the single strongest reason the architecture moves indexing to the **organizer-local indexer** (the organizer's machine does the heavy inference; Render serves the lightweight API). Do the §4 RAM optimizations regardless.
- **15-minute spin-down → cold starts.** The participant-facing flow must tolerate a ~1-minute first-request delay after idle. Communicate it; don't let a cold start look like a failure.
- **Bandwidth is not a clean fixed free number in 2026.** Render changed bandwidth allowances during 2026 (community reports of paid-plan bandwidth cuts on ~23 Apr 2026). **Could not confirm a specific free-tier GB figure** — treat egress as metered-and-billable-on-overage and keep photo bytes flowing Drive→browser as leanly as possible. **Verify the current number in the Render dashboard/pricing before relying on any figure.**

> RAM figure note: one mid-2026 third-party review cited 256 MB for the Free instance; the **official free docs say 512 MB**, which is the figure used here. If Render's live pricing differs at decision time, trust the live page.

### 2.3 Google Drive API quotas
Photos live in the organizer's Drive; the service account reads them (indexing) and the backend streams them (delivery). Drive API quotas therefore apply.

- Google's documented model (2026) is **quota-unit based**: on the order of **1,000,000 units/min per project** and **325,000 units/min per user per project** (the two figures are swapped between two copies of Google's page — treat as approximate). Per-method cost varies: a read like `files.get` ≈ 5 units, a `files.list` ≈ 100 units. An older model cited **12,000 queries/60s** per project and per user.
- Exceeding limits returns **403 / 429**; use **exponential backoff** (the Drive client already has retry/backoff — `CURRENT_SYSTEM_AUDIT.md` §2).
- Google has signalled changes landing **24 Nov 2026** (Scaled Tier enrollment for higher quotas) and possible future billing for overage — **unclear/subject to change.**

> **Could not pin a single authoritative current number** — Google's own pages disagree and the model is changing. **Verify in the Google Cloud console** ("Quotas & System Limits" for the project), which shows the limits that actually apply. Design indexing to batch-read within backoff and avoid hammering Drive.

---

## 3. Mapping quotas → ceilings (why the §1 defaults exist)

| Proposed quota | Guards against | Binding ceiling |
|---|---|---|
| 2 active events / org | DB growth, concurrent index load | Supabase 500 MB DB; Render 512 MB RAM |
| 1,000 photos / event | DB rows, Drive read volume, indexing time | Supabase 500 MB DB; Drive API units |
| 5,000 face records / event | **DB size (embeddings)** | **Supabase 500 MB DB** (tightest) |
| 50,000 face records / platform | Total embedding footprint | **Supabase 500 MB DB** (tightest) |
| 15-day availability | Unbounded retention of biometric data | Retention policy + DB size |
| 5 searches / participant / day | Abuse, egress, inference cost | Render bandwidth; cold-start cost |
| 120-min search session | Stale sensitive data | Retention policy (not a provider limit) |

The **Supabase 500 MB database size** and the **Render 512 MB RAM** are the two hard walls everything else is sized to stay behind.

---

## 4. Enforcement notes

- **Atomic, server-side.** Quotas are enforced **server-side** and **atomically** — the check and the reservation happen in the same transaction so two concurrent requests cannot both pass a "one slot left" check. Never trust a client-side count.
- **Near limits:** when an org/event/platform nears a ceiling:
  - **Pause new event creation** (and new indexing) rather than letting the DB overflow.
  - **Explain clearly** to the organizer which limit was hit and what to do (delete an old event, wait for an event to expire).
  - **Preserve existing** events/data — degrade by refusing *new* load, never by dropping live data.
  - **Clean expired** records first (the retention sweeper, `PRIVACY_AND_RETENTION.md` §3) — reclaiming space from expired events is the primary relief valve.
- **Never auto-upgrade to paid.** The platform is zero-budget by design. Hitting a ceiling must **never** silently move the org/project to a paid plan or incur a bill. Degrade and inform; let a human decide to pay.

---

## 5. Verified vs. not

**Verified (2026-12-09, official pages):**
- Supabase Free: 500 MB DB, 5 GB egress + 5 GB cached, 50,000 MAU, 1 GB storage, 2 projects, 1-week pause.
- Render Free: 0.1 CPU / 512 MB RAM, 750 instance hours/month, 15-min spin-down (~1-min cold start), free Postgres expires 30 days (+14-day grace).
- App RAM peaks (685 MB indexing) — from `CURRENT_SYSTEM_AUDIT.md` §4.

**Not verified / changing:**
- **Render free-tier outbound bandwidth** — no clean fixed free number confirmed for 2026; metered and billable on overage. Verify in-dashboard.
- **Google Drive API exact current quota** — Google's own pages disagree and the model is shifting (quota-unit model; changes dated 24 Nov 2026). Verify in Google Cloud console.
- **All §1 quota defaults** — proposals only; not benchmarked.

**Sources:**
- https://supabase.com/pricing
- https://render.com/docs/free
- https://render.com/pricing.md
- https://developers.google.com/workspace/drive/api/guides/limits
- https://developers.google.com/drive/api/v3/quotas
