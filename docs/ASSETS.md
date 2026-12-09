# HeyMe — visual assets to generate

The UI now uses **real line-icons and real-photo slots** instead of emojis and
fake gradient images. Where a real image is expected, the app shows a clean
neutral frame until you drop the file in — so nothing ever looks broken.

Drop each file at the exact path below (under `frontend/public/…`), then redeploy.
All paths are **web paths**; on disk they live at `frontend/public/<path>`.

## 1. Logos (have these; SVG upgrades optional)
| Path | What | Spec |
|---|---|---|
| `/brand/heyme-logo.png` | HeyMe icon + wordmark (✅ in place) | Transparent PNG. An **SVG** version would be sharper at large sizes — nice-to-have. |
| `/brand/itadaki-logo.png` | ITADAKI 17 wordmark (✅ in place, shown in the footer "A product by ITADAKI 17") | Transparent PNG. |
| `/brand/heyme-icon.png` | **Square icon only** (just the blue rounded-square mark, no wordmark) — for favicon / app icon / event tiles | 512×512 PNG, transparent or solid. |

## 2. Landing hero collage — **real event photos** (highest impact)
Four candid event photos shown as polaroids in the hero. Bright, youthful,
group/selfie energy (people enjoying an event). Until added, they render as clean
neutral frames.

| Path | Spec |
|---|---|
| `/brand/collage/1.jpg` | ~700×700, JPG, candid/selfie |
| `/brand/collage/2.jpg` | ~700×700, JPG, group shot |
| `/brand/collage/3.jpg` | ~700×700, JPG, crowd/stage or fun moment |
| `/brand/collage/4.jpg` | ~700×700, JPG, candid |

Style: warm, real, slightly saturated; faces OK (these are *demo* photos, so use
your own event pics, stock you're licensed for, or AI images **you don't present
as real people's records**). Square framing works best.

## 3. Social / SEO (recommended before launch)
| Path | What | Spec |
|---|---|---|
| `/brand/og.jpg` | Link-preview image (WhatsApp/Twitter/etc. when the event link is shared) | **1200×630** JPG — logo + "Find your event photos fast." on the cream background |
| `/favicon.png` (replace current) | Browser tab icon | 64×64 and 180×180 (apple-touch) PNG of the square HeyMe mark |

## 4. Optional nice-to-haves
- A **mono/white ITADAKI logo** for any dark section later.
- A per-event **default cover illustration** (currently a neutral icon tile).
- A short **hand-drawn doodle set** if you want more than the built-in SVG ones
  (squiggle, arrow, sparkle, spark are already code-drawn — no asset needed).

---

### What I need from you, summarized
1. **4 real event photos** → `/brand/collage/1–4.jpg` (the hero). *Biggest visual win.*
2. **Square HeyMe icon** → `/brand/heyme-icon.png` + favicon.
3. **OG image** (1200×630) → `/brand/og.jpg`.

Everything else (icons, doodles, layout, the ITADAKI footer) is already done in
code. Generate those three and the landing goes from "clean" to "wow."
