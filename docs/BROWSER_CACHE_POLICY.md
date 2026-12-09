# Browser Cache Policy

**Product:** Event-based personal photo retrieval (facial recognition) — *A product by ITADAKI 17*.
**Purpose:** Define exactly what the frontend may and may not keep in browser-side storage, so that private participant photos and any sensitive data never persist on a device or in a shared cache.
**Audience:** Frontend engineers (React 19 / Vite SPA), reviewers.
**Last reviewed:** 2026-12-09.

> Guiding rule: **private, authenticated content lives in transient memory only.** Anything durable in the browser (localStorage, IndexedDB, Cache Storage, Service Worker caches, shared CDNs) is reserved for **non-sensitive** data and **public** static assets. When in doubt, do not persist.

---

## 1. `localStorage` — non-sensitive preferences only

**Allowed (and nothing else):**
- `theme` (e.g. light/dark)
- `language` / locale
- `reduced-motion` preference
- dismissed one-time hints / tips (e.g. "has seen camera tip")

**Forbidden in localStorage:** anything in Category A/B/C of `PRIVACY_AND_RETENTION.md` — no tokens, no session identifiers, no email/account data, no selfies, no embeddings, no photo bytes or Drive IDs, no search results, no event face data, no matched-photo lists.

Rationale: `localStorage` is durable, same-origin, and readable by any script on the origin. It is appropriate only for cosmetic, non-identifying preferences.

---

## 2. `sessionStorage` — minimal non-sensitive navigation state

**Allowed:** small, non-sensitive, per-tab navigation state that improves UX and is safe to lose — e.g. the current step in the selfie-capture flow, a scroll position, a "returning from camera" flag.

**Forbidden:** the same list as §1. In particular, never put the search token, matched photo IDs, selfies, or embeddings in `sessionStorage`.

Rationale: `sessionStorage` clears on tab close but is still durable within the session and readable by origin scripts — not a place for sensitive data.

---

## 3. Cache Storage / Service Worker — public static assets only

The Service Worker and Cache Storage are for **versioned public static assets only** — never for private or authenticated responses.

| Content | Strategy |
|---|---|
| **Hashed/versioned build assets** (JS/CSS/fonts with content hashes) | **Cache-first** — safe because the hash changes when content changes |
| **Public, non-hashed static assets** (e.g. public marketing images, icons) | **Stale-while-revalidate** |
| **Private / authenticated API responses** (anything under the participant/organizer APIs) | **Network-only — never cached by the SW** |

Hard rules:
- The Service Worker **must not** cache any authenticated API response, participant gallery response, matched-photo stream, or anything carrying session/token context.
- The SW cache allowlist is **origin-scoped and content-type/path-scoped**: only the known public-asset paths. A fetch handler must **bypass** (network-only, no `cache.put`) any request to private endpoints.
- No private data in a shared CDN cache (see §6).

---

## 4. Private participant gallery — transient browser memory only

The gallery of a participant's matched photos is **private, authenticated content**. It must exist **only in transient page memory** for the life of the view, and leave **no durable trace** on the device.

Required behaviour:
- **Lazy loading** — fetch thumbnails/photos as they enter the viewport, not all at once.
- **`AbortController`** — every in-flight photo request is abortable; abort on scroll-away, navigation, or component unmount.
- **Bounded concurrency** — cap simultaneous photo downloads (a small fixed limit) to protect both the free-tier backend and device memory.
- **Temporary object URLs** — render fetched image blobs via `URL.createObjectURL`, held in component state/refs only.
- **Memory eviction** — as the user scrolls, release off-screen images: revoke their object URLs and drop references so they can be garbage-collected. Keep only a bounded window of decoded images resident.
- **Cleanup on navigate-away** — on unmount / route change / tab hide, **`URL.revokeObjectURL`** every outstanding object URL and clear all photo references.

**Never, for private previews:**
- Never persist private previews to **Cache Storage** or **IndexedDB**.
- Never let the **Service Worker** cache a private gallery response.
- Never allow a **shared CDN** to cache private responses.

**Server cooperation:** private responses (gallery lists, photo streams, any authenticated API) must be sent with **`Cache-Control: no-store`** (and `private` where a response is user-specific) so no layer — browser HTTP cache, SW, or intermediary — retains them. (The existing delivery route uses `private, max-age=300`; for truly private previews the policy is **`no-store`** — tighten it, do not rely on `max-age`.)

---

## 5. Cache invalidation triggers

Clear **all** browser-side caches and in-memory private data immediately on any of:
- **Logout.**
- **Account change / switch.**
- **Session expiry** (including the 120-minute search-session TTL from `PRIVACY_AND_RETENTION.md`).
- **Access revoked** (organizer removes participant access, membership change).
- **Event unpublished / expired** (event past its availability window).
- **Navigate away from a sensitive screen** (gallery, results, camera) — revoke object URLs and drop references.

"Clear" means: revoke outstanding object URLs, drop in-memory photo/result references, clear any non-sensitive session navigation state tied to the private view, and ensure no private response sits in any cache (there should be none, per §3/§4).

---

## 6. User downloads vs. app-managed caches

Distinguish two very different things:
- **User-requested downloads** — when a participant deliberately saves a photo to their device. This is the **user's file, under the user's control**, outside this policy. We do not restrict it; the user chose to keep their own photo.
- **App-managed caches** — anything the app stores on the user's behalf (localStorage, sessionStorage, Cache Storage, IndexedDB, SW caches, HTTP cache, CDN). These are governed entirely by this policy. The app must never silently persist private content "for convenience."

---

## 7. Summary rules

1. Durable browser storage is for **non-sensitive prefs** and **public versioned assets** only.
2. Private, authenticated content is **memory-only**, bounded, abortable, and cleaned up on navigate-away.
3. Private responses carry **`no-store`**; the SW and shared CDNs never see them cached.
4. Any auth/access/session change **flushes** private in-memory data and caches immediately.
5. A file the **user chose to download** is theirs; an **app-managed cache** is ours to keep empty of private data.
