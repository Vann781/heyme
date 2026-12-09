# Privacy and Retention

**Product:** Event-based personal photo retrieval (facial recognition) — *A product by ITADAKI 17*.
**Posture:** Privacy-first, multi-tenant, zero-budget. Organizer-local indexing; public participants. Selfies and query embeddings are never permanently stored; event face indexes are **temporary biometric records that expire with the event**.
**Last reviewed:** 2026-12-09.

> Nothing here is legal advice. This document records the data model, the retention rules the system must enforce, accurate user-facing privacy wording, and the open compliance questions. Unresolved items are marked **BLOCKER** and must be resolved before a public biometric launch. **This document does not assert full DPDP compliance** — see §6.

---

## 1. Data categories

Every piece of data this platform touches falls into exactly one of four categories.

### Category A — Minimal persistent account data
The small amount of data kept for as long as a user has an account.
- Participant: account identifier derived from Google OAuth (`openid email profile`) — email, display name, a stable user id. No password (Google is the identity provider).
- Organizer: the same, plus organization membership and role.
- Organization: name, owner, membership list.
- **Retention:** until the user/organization deletes the account (see §3).

### Category B — Essential operational data
Non-sensitive records needed to run an event; not biometric.
- Event metadata: name, organizer/org ownership, status, availability window, `created_at`/`expires_at`.
- Photo **references** (Google Drive file IDs + minimal metadata) — **not the photo bytes**. Drive remains the source of truth; photos are never copied into app storage.
- Index job records (the organizer-local indexer's `index_jobs` queue), failed-job diagnostics.
- Security/audit logs.
- **Retention:** event-scoped entities live for the event lifetime; logs and diagnostics are short-lived (see §3).

### Category C — Temporary sensitive (biometric) data
Sensitive data the system holds only as long as strictly necessary. **This is the category that makes us a processor of biometric data.**
- **Event face index** — the `face_embeddings` for an event: 512-d vectors derived from the faces in the organizer's event photos. Temporary biometric records. **Retention = event lifetime**, deleted on event expiry/deletion/privacy request.
- **Selfies** (3 live-captured images per search) — held **in memory only**, never written to disk, never persisted. Used to produce query embeddings, then discarded.
- **Query embeddings** — the 512-d vectors derived from the selfies at search time. Exist only for the duration of the current search operation.
- **Temporary image files** — photo bytes pulled from Drive during an indexing operation; held transiently, discarded as soon as embeddings are produced.
- **Search sessions + results** — the token-scoped record of which photo IDs a search returned (`search_sessions`, `search_session_photos`). Short TTL.
- **Verification sessions** — any short-lived challenge/verification state.

### Category D — Never collected / never retained
- Selfie images are **never** persisted (Category C holds them in memory only, then discards — they are never stored at rest).
- Query embeddings are **never** permanently stored.
- Raw photo bytes are **never** copied into app storage — only referenced in Drive.
- No passwords (Google OAuth is the identity provider).
- No payment data (zero-budget; no billing).
- No special-category data beyond faces (no health, financial, location-tracking, behavioral profiling, or advertising data).
- No face data about anyone outside the event scope, and no cross-event comparison.

---

## 2. Model note (links to `docs/MODEL_LICENSES.md`)

The embeddings in Categories C are produced by the InsightFace models (§ `MODEL_LICENSES.md`). Public automated biometric search is **gated** on the model-weight licensing blocker and on identity-assurance limits. This privacy document assumes that gate is respected: **until it is cleared, unrestricted public biometric search stays disabled.**

---

## 3. Retention policy

Every temporary entity carries **`created_at` + `expires_at` + ownership** and is swept by an **automated cleanup job**. The audit (`CURRENT_SYSTEM_AUDIT.md` §6) records that today only `search_sessions` has a TTL and cleanup runs opportunistically — the target requires `expires_at` + ownership + scheduled cleanup on **every** temporary entity. That work is a prerequisite for the guarantees below.

| Entity | Category | Retention | Owner | Cleanup |
|---|---|---|---|---|
| Account (participant / organizer / org) | A | Until deletion | The user / org | On deletion request |
| Event metadata + photo references | B | Event lifetime | Organizer / org | On event expiry/deletion |
| **Event face index** (`face_embeddings`) | **C** | **Event lifetime** | Organizer / org | On event expiry/deletion/privacy request |
| **Selfies** | C | **Current operation only** (in memory) | Participant | Discarded when the search request ends |
| **Query embeddings** | C | **Current operation only** | Participant | Discarded when the search operation ends |
| **Temporary image files** | C | **Current indexing operation only** | Organizer (local indexer) | Deleted as soon as embeddings are produced; stale-temp sweep on startup |
| **Verification sessions** | C | **Short-lived** | Participant | Automated sweep |
| **Search sessions + results** | C | **Max 120 minutes** | Participant | Automated sweep; `deleteExpired…` on a schedule |
| **Event availability** (participant visibility window) | B | **Default 15 days** (configurable per event) | Organizer | Event hidden/expired at window end |
| **Failed-job diagnostics** | B | **Short** | Organizer / platform | Automated sweep |
| **Security audit logs** | B | **Default 7 days** | Platform | Automated sweep |

### Immediate inaccessibility rule

> **An expired record becomes inaccessible the instant it expires — even before it is physically deleted.** Cleanup is a background job; access control must not wait for it. A search token past its 120-minute TTL, an event past its availability window, or a face index past the event lifetime must be refused at the access layer immediately, independent of when the sweeper next runs.

### Backups caveat (do not overclaim deletion)

> We delete records from the live system on expiry/request. We **do not** promise *immediate, irreversible* deletion from provider-managed backups (Supabase-managed backups/PITR) if the provider cannot guarantee it. Provider backups roll off on the provider's own schedule. User-facing copy must say live-system data is deleted and that residual copies in managed backups age out per the provider's retention — not "instantly erased everywhere."

---

## 4. Accurate privacy wording (do NOT overclaim)

Marketing and in-product copy must be **literally true**. Two tempting claims are false and are prohibited.

**Prohibited claim 1 — "Photos never leave Google Drive."**
False. Authorized processing and delivery **temporarily retrieve the bytes**: the indexer downloads photos to compute embeddings, and delivery streams a matched photo Drive→backend→browser.

**Prohibited claim 2 — "We store no biometric data."**
False while **event face indexes exist**. Those indexes *are* biometric data (temporary, event-scoped — but biometric).

**Approved wording:**

> "Original photographs remain in your organizer's Google Drive. Images are temporarily processed for authorized photo discovery and delivery."

> "To find your photos, we create a temporary face index for the event. It is biometric data, it is used only to match faces within that one event, and it is deleted when the event ends. Your selfies are never stored — they are used to search and then discarded."

Supporting true statements we *may* make: selfies are never written to disk or retained; query embeddings are discarded after the search; we never copy your photos into our own storage; we never compare faces across events; search results expire within 120 minutes.

---

## 5. Participant-is-not-an-account problem

People appear in event photos who **never signed up** and never consented. A participant searching for *their own* face can still surface photos containing **other, non-consenting** people.

Required arrangements (must be in place before public biometric search is enabled):
1. **Processing/permission arrangement via the organizer.** The organizer controls the event and its photos and is the party with a relationship to the people photographed. The organizer must have a lawful basis to have those people's images processed for face matching, and must represent that to the platform. The platform acts as processor on the organizer's instructions; the organizer-local indexer model reinforces this (the organizer processes their own photos on their own machine).
2. **Notice to attendees.** Organizers must notify attendees that an automated face-matching service is in use for the event, what it does, and how to object / request deletion — before or at the event.
3. **Non-biometric alternative (must exist).** For attendees who do not consent to face matching, provide a path that does **not** rely on biometrics — e.g. browse-by-event / manual access to the shared gallery, or organizer-assisted delivery. Biometric search must be **opt-in**, with a working non-biometric fallback, never the only way to get one's photos.

> **BLOCKER.** The lawful basis for processing the faces of non-consenting third parties who appear in event photos is not resolved. The organizer-as-controller / platform-as-processor split, the attendee notice mechanism, and the deletion/objection path for a person who is *not a platform user* must be defined and confirmed before public launch.

---

## 6. India DPDP Act 2023 — applicable obligations and open items

The Digital Personal Data Protection Act, 2023 (DPDP) is the relevant Indian framework. The Act and its Rules are being phased in, so specifics must be re-checked against the official Act text and current Rules at decision time. **We do not assert compliance here; we record obligations and gaps.**

### 6.1 What the authoritative reading says
- **No GDPR-style "special category" for biometrics in the Act itself.** Unlike GDPR, the DPDP Act does **not** create a separate "sensitive/biometric" tier with its own rules — it applies its protections to personal data generally. (Note: biometric data *was* treated as sensitive under the earlier 2011 SPDI Rules; and large-scale handlers of biometric data may be designated **Significant Data Fiduciaries** with heightened duties — audits, Data Protection Impact Assessments.) **Not having a special tier does not lower our bar:** faces are still personal data, and we should hold them to a high standard regardless.
- **Consent must be free, specific, informed, unconditional, unambiguous, with clear affirmative action, and for a specified purpose.** Consent **must not be pre-selected/pre-ticked** — a pre-checked "I agree to face matching" box is not valid consent.
- **Minors:** processing a child's data requires **verifiable parental/guardian consent**; tracking, behavioural monitoring and targeted advertising directed at minors are restricted; for a minor the parent/guardian exercises the data principal's rights.
- **Data Principal rights:** access, **correction**, **erasure/deletion**, grievance redressal, nomination, and **withdrawal of consent** (withdrawal must be as easy as giving it). A registered **Consent Manager** may be used as a single point to give/review/withdraw consent.
- **Purpose limitation & data minimisation,** security safeguards, and breach notification duties apply.

### 6.2 How this product must respond
- **Consent:** biometric face matching is **opt-in**, with an **unchecked** affirmative control and a clear purpose statement ("match your face within this one event"). Separate from any account creation / login consent.
- **Minors:** **avoid minors in the initial biometric pilot.** We cannot reliably obtain verifiable parental consent at event scale, so the initial pilot excludes minors from biometric matching; they use the non-biometric path (§5). This is a scoping decision, recorded as a constraint.
- **Deletion/correction rights:** provide a self-service deletion request for participants and an organizer-side event/face-index deletion. Deletion removes live-system data immediately (with the backups caveat, §3). Document how a **non-account third party** (§5) exercises deletion/objection.
- **Roles:** define who is the **Data Fiduciary** (likely the organizer, as event/photo controller) vs. **Data Processor** (the platform) in writing; this drives who owns consent and notices.
- **Notice:** publish a privacy notice describing data collected, purpose, retention, rights, and grievance contact.

### 6.3 Open compliance items (BLOCKERS — do not assert compliance)
- **BLOCKER:** Fiduciary vs. processor roles (organizer vs. platform) are not formally established.
- **BLOCKER:** Verifiable-consent mechanism for participants, and for non-account third parties in photos (§5), is not built.
- **BLOCKER:** Grievance-redressal / Consent-Manager approach and a data-principal rights workflow (access/correction/erasure/withdrawal) are not defined.
- **BLOCKER:** Significant-Data-Fiduciary designation risk (large-scale biometric processing) and the resulting audit/DPIA duties are unassessed.
- **BLOCKER:** Minors handling at scale — pilot excludes minors; a durable approach is unresolved.
- **BLOCKER:** Breach-notification process is not defined.

> These must be resolved, in writing and where appropriate with counsel, before public biometric search is enabled. Until then, treat DPDP compliance as **in progress, not achieved.**

---

## 7. Verified vs. not

**Verified (2026-12-09):** data categories, flows, and current retention gaps — read directly from `CURRENT_SYSTEM_AUDIT.md` and the backend services. DPDP points on consent (no pre-selection), minors (verifiable parental consent; restrictions on tracking/targeting), data-principal rights (access/correction/erasure/withdrawal/grievance/nomination), Consent Manager, and the absence of a GDPR-style special-category tier — from authoritative commentary on the Act (see sources).

**Not verified / open:** every item in §5 and §6.3 (legal-basis and compliance questions requiring the owner + counsel). The precise, current DPDP **Rules** detail and timelines were not retrieved from the primary statute/Rules notifications and must be confirmed at decision time.

**Sources:**
- https://www.indiacode.nic.in/bitstream/123456789/22037/2/a2023-22.pdf (the Act)
- https://fpf.org/blog/the-digital-personal-data-protection-act-of-india-explained/
- https://trustarc.com/resource/indias-digital-personal-data-protection-act-dpdpa/
- https://www.dlapiperdataprotection.com/index.html?c=IN
