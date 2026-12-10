/**
 * Static marketing/SEO pages for Hey Me.
 *
 * These are plain HTML (no React, no app JS) so they are fully crawlable on a
 * direct load and stay lightweight — the camera + ONNX search assets load only
 * inside the app flows. They reuse the same design-system classes as the app
 * (see src/index.css); `@source` in index.css makes Tailwind scan this file so
 * the utility classes used here end up in the compiled CSS.
 *
 * scripts/prerender-marketing.mjs renders each entry to dist/<path>/index.html
 * (with per-route <head>) and builds sitemap.xml from this list.
 *
 * Facts about Hey Me come from the repo README and the live product. Competitor
 * facts were checked on their official sites on 2026-12-10 and are attributed;
 * anything not confirmable is labelled "Not verified" rather than invented.
 */

export const ORIGIN = 'https://heyme.itadaki17.tech';
const REPO = 'https://github.com/Vann781/heyme';
const PARENT = 'https://www.itadaki17.tech';
const CHECKED = '2026-12-10';

/* ----------------------------------------------------------- shared chrome */
function header() {
  return `
    <header class="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
      <a href="/" class="inline-flex items-center" aria-label="Hey Me home">
        <img src="/brand/heyme-logo.png" alt="Hey Me" class="h-11 w-auto" />
      </a>
      <nav class="hidden items-center gap-7 text-[15px] font-semibold text-ink-soft md:flex">
        <a href="/for/college-fests" class="hover:text-ink">For college fests</a>
        <a href="/guides/google-drive-event-photo-sharing" class="hover:text-ink">Guide</a>
        <a href="/compare/fotoowl-kwikpic-alternatives" class="hover:text-ink">Compare</a>
        <a href="/open-source" class="hover:text-ink">Open source</a>
      </nav>
      <a href="/login" class="btn btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm">Create an event</a>
    </header>`;
}

function footer() {
  return `
    <footer class="relative z-10 border-t border-line">
      <div class="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <nav class="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-ink-soft">
          <a href="/for/college-fests" class="hover:text-ink">For college fests</a>
          <a href="/compare/fotoowl-kwikpic-alternatives" class="hover:text-ink">FotoOwl &amp; Kwikpic alternatives</a>
          <a href="/guides/google-drive-event-photo-sharing" class="hover:text-ink">Google Drive sharing guide</a>
          <a href="/open-source" class="hover:text-ink">Open source</a>
          <a href="/help" class="hover:text-ink">Help &amp; contact</a>
          <a href="/privacy" class="hover:text-ink">Privacy</a>
        </nav>
        <div class="mt-6 flex flex-col items-center justify-between gap-4 border-t border-line pt-6 sm:flex-row">
          <a href="${PARENT}" target="_blank" rel="noreferrer" class="flex items-center gap-2 text-sm text-muted hover:text-ink">
            <span>A product by</span>
            <img src="/brand/itadaki-logo.png" alt="ITADAKI 17" class="h-5 w-auto" />
          </a>
          <a href="${REPO}" target="_blank" rel="noreferrer" class="text-sm font-semibold text-muted hover:text-ink">
            MIT-licensed source code · View on GitHub
          </a>
        </div>
      </div>
    </footer>`;
}

function breadcrumb(label) {
  return `<p class="text-sm font-semibold text-muted"><a href="/" class="hover:text-ink">Hey Me</a> / ${label}</p>`;
}

function cta(heading = 'Run Hey Me at your next event') {
  return `
      <section class="mx-auto mt-14 max-w-3xl px-5 sm:px-8">
        <div class="card lift p-8 text-center">
          <h2 class="title-sm text-2xl text-ink">${heading}</h2>
          <p class="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed text-ink-soft">
            Connect a Google Drive folder, publish a link and QR, and let guests find themselves with
            three selfies. The source code is free under MIT.
          </p>
          <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
            <a href="/login" class="btn btn-primary inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px]">Create an event</a>
            <a href="${PARENT}" target="_blank" rel="noreferrer" class="btn btn-ghost inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px]">Talk to ITADAKI 17</a>
          </div>
        </div>
      </section>`;
}

/** Wrap a page's inner content with header, hero head and footer. */
function page({ kicker, h1, lede, content }) {
  return `
    <div class="relative min-h-screen overflow-hidden">
      <span class="blob -left-24 -top-24 h-96 w-96" style="background-color:var(--color-grape-soft)"></span>
      ${header()}
      <main class="relative z-10 mx-auto max-w-3xl px-5 pb-16 pt-4 sm:px-8">
        ${breadcrumb(kicker)}
        <h1 class="title mt-4 text-[clamp(2.1rem,5vw,3.3rem)] text-ink">${h1}</h1>
        <p class="mt-5 text-[18px] leading-relaxed text-ink-soft">${lede}</p>
        ${content}
      </main>
      ${footer()}
    </div>`;
}

/* --------------------------------------------------------- content helpers */
function h2(t) {
  return `<h2 class="title-sm mt-12 text-2xl text-ink">${t}</h2>`;
}
function p(t) {
  return `<p class="mt-4 text-[16px] leading-relaxed text-ink-soft">${t}</p>`;
}
function steps(items) {
  return `<ol class="mt-6 grid gap-4">${items
    .map(
      ([h, b], i) => `
        <li class="card p-5">
          <div class="flex items-start gap-4">
            <span class="title grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-white">${i + 1}</span>
            <div><h3 class="title-sm text-lg text-ink">${h}</h3><p class="mt-1 text-[15px] leading-relaxed text-ink-soft">${b}</p></div>
          </div>
        </li>`,
    )
    .join('')}</ol>`;
}
function faq(items) {
  return `<div class="mt-6 grid gap-3">${items
    .map(
      ([q, a]) => `
        <details class="card p-5">
          <summary class="title-sm cursor-pointer text-[17px] text-ink">${q}</summary>
          <p class="mt-2 text-[15px] leading-relaxed text-ink-soft">${a}</p>
        </details>`,
    )
    .join('')}</div>`;
}

/* ================================================================= PAGES == */

/* ---- 1. For college fests --------------------------------------------- */
const forCollegeFests = page({
  kicker: 'For college fests',
  h1: 'QR code photo sharing for college fests and hackathons',
  lede:
    'Saw our reel? Here is how Hey Me gets every attendee their own fest photos. You share one link or QR; each person takes three quick selfies and downloads the shots they are actually in. No guest sign-ups, and the full album stays in your own Google Drive.',
  content: `
    ${h2('How it works for organizers')}
    ${steps([
      ['Sign in with Google', 'The organizer signs in at the Hey Me organizer area. Attendees never sign in.'],
      ['Connect your Google Drive album', 'Point Hey Me at the Drive folder that already holds the fest photos. The originals stay in your Drive — Hey Me reads them, it never copies them out.'],
      ['Process the photos', 'The face-indexing runs in the organizer’s own browser, so it is fast and costs nothing on the server. Only temporary face measurements are stored, not the photos.'],
      ['Publish and share a link + QR', 'Print the QR for the venue or drop the link in your fest WhatsApp group and Instagram story.'],
    ])}
    ${h2('How it works for attendees')}
    ${steps([
      ['Open the event link or scan the QR', 'Works in the phone browser — nothing to install.'],
      ['Take three quick selfies', 'Front, slightly left, slightly right, captured live. Three angles find more of your photos and avoid matching the wrong person.'],
      ['Download your matches', 'Every photo they appear in, group shots included. No account, no scrolling through 800 pictures.'],
    ])}
    ${h2('Questions campus teams ask')}
    ${faq([
      ['Do guests need an account or app?', 'No. Attendees just open the link and take three selfies in the browser. The only sign-in is for you, the organizer.'],
      ['Can I share a QR code?', 'Yes. Every event has a shareable link and a QR you can print for the venue or add to a poster.'],
      ['Where do the photos live?', 'In your organizer Google Drive. Hey Me reads the album to find matches and streams a matched photo to the one person who searched; the album is never re-hosted or made public.'],
      ['Is it free? Can we run a pilot?', 'The source code is free and MIT-licensed. Hosted use is currently a controlled pilot (the face-recognition model weights are research-licensed), so start by creating an event or reaching out to ITADAKI 17 to run your fest.'],
      ['What about blurry or tiny faces?', 'Very small faces in large group shots, or heavily WhatsApp-compressed photos, may not match. Sharp, reasonably sized faces work best.'],
    ])}
    <p class="mt-10 text-[15px] leading-relaxed text-ink-soft">
      New to the workflow? Read the <a href="/guides/google-drive-event-photo-sharing" class="font-semibold text-accent hover:text-accent-ink">Google Drive event photo sharing guide</a>,
      see <a href="/compare/fotoowl-kwikpic-alternatives" class="font-semibold text-accent hover:text-accent-ink">how Hey Me compares to FotoOwl and Kwikpic</a>,
      or run it yourself from the <a href="/open-source" class="font-semibold text-accent hover:text-accent-ink">open-source project</a>.
    </p>
    ${cta('Run Hey Me at your fest or hackathon')}`,
});

/* ---- 2. Compare: FotoOwl & Kwikpic alternatives ----------------------- */
const compareRow = (label, heyme, fotoowl, kwikpic) => `
  <tr class="border-t border-line align-top">
    <th scope="row" class="py-3 pr-4 text-left text-[14px] font-semibold text-ink">${label}</th>
    <td class="px-3 py-3 text-[14px] leading-relaxed text-ink-soft">${heyme}</td>
    <td class="px-3 py-3 text-[14px] leading-relaxed text-ink-soft">${fotoowl}</td>
    <td class="px-3 py-3 text-[14px] leading-relaxed text-ink-soft">${kwikpic}</td>
  </tr>`;

const compare = page({
  kicker: 'Compare',
  h1: 'FotoOwl and Kwikpic alternatives for college fests',
  lede:
    'Choosing an event-photo tool for a fest or hackathon? Here is an honest side-by-side of Hey Me, FotoOwl and Kwikpic — where the original photos live, how organizers set up, how guests get their shots, and sharing and pricing. Hey Me is made by ITADAKI 17, so treat our column as the vendor speaking; competitor details were checked on their official sites and anything we could not confirm is marked “Not verified”.',
  content: `
    <div class="mt-8 overflow-x-auto">
      <table class="w-full min-w-[720px] border-collapse text-left">
        <caption class="sr-only">Hey Me compared with FotoOwl and Kwikpic, checked ${CHECKED}</caption>
        <thead>
          <tr>
            <th class="py-3 pr-4 text-left text-[13px] font-semibold uppercase tracking-wide text-muted"></th>
            <th class="px-3 py-3 text-left text-[15px] font-semibold text-ink">Hey Me</th>
            <th class="px-3 py-3 text-left text-[15px] font-semibold text-ink">FotoOwl</th>
            <th class="px-3 py-3 text-left text-[15px] font-semibold text-ink">Kwikpic</th>
          </tr>
        </thead>
        <tbody>
          ${compareRow('Who makes it', 'ITADAKI 17 (this is the vendor’s own page)', 'FotoOwl.AI', 'Kwikpic')}
          ${compareRow(
            'Where originals live',
            'Your own Google Drive, read-only. Hey Me never copies or re-hosts the album.',
            'Stored on FotoOwl’s cloud infrastructure; the site lists Google Drive, Dropbox and Box as “connect storage” integrations. Whether originals stay in your Drive: Not verified.',
            'Photos are uploaded into Kwikpic groups and hosted on their platform. Underlying storage provider: Not verified.',
          )}
          ${compareRow(
            'Guest access',
            'No account and no app — open the link, take three live selfies in the browser.',
            '“No app to install”; guests scan a QR or open a link and take a selfie in the browser. Whether a full account is required: Not verified.',
            'Guests sign up with phone or email and register their face with a selfie (per their site).',
          )}
          ${compareRow(
            'How guests find their photos',
            'Three selfies matched by face recognition against that one event only.',
            'Face recognition (optional — guests can also browse manually), per their site.',
            'AI face recognition in the Kwikpic app.',
          )}
          ${compareRow(
            'QR / link sharing',
            'One shareable link and a printable QR per event.',
            'Per-event printable QR code plus a shareable gallery link.',
            'Shareable groups and links in-app. QR: Not verified.',
          )}
          ${compareRow(
            'Selfie / biometric handling',
            'Selfies exist in memory for one search then are discarded; the event face-index expires with the event.',
            'Not verified.',
            'Face is registered to the account; retention terms: Not verified.',
          )}
          ${compareRow(
            'Pricing / availability',
            'Code is free and MIT-licensed. Hosted use is a controlled pilot (research-licensed model weights) — no public paid plans.',
            'Free “Rider” plan (listed as 1,000 images) plus paid plans from ₹494/month billed yearly, with a 30-day trial (checked ' + CHECKED + ').',
            'Free app with paid professional plans. Exact pricing: Not verified — see their pricing page.',
          )}
          ${compareRow(
            'Open source',
            'Yes — MIT, on GitHub.',
            'Not stated on their site.',
            'Not stated on their site.',
          )}
        </tbody>
      </table>
    </div>
    <p class="mt-4 text-[13px] leading-relaxed text-muted">
      Competitor details checked ${CHECKED} on
      <a href="https://fotoowl.ai/" target="_blank" rel="noreferrer nofollow" class="underline hover:text-ink">fotoowl.ai</a>
      (<a href="https://fotoowl.ai/pricing" target="_blank" rel="noreferrer nofollow" class="underline hover:text-ink">pricing</a>) and
      <a href="https://kwikpic.in/" target="_blank" rel="noreferrer nofollow" class="underline hover:text-ink">kwikpic.in</a>.
      Their products change — confirm current details on their official sites. “Not verified” means we could not confirm it from their public pages.
    </p>

    ${h2('When Hey Me is the better fit')}
    ${p('Pick Hey Me when the album already lives in a college or club Google Drive and you want attendees to get their photos without creating yet another account — and when you want the exact code running your event to be inspectable and self-hostable under MIT.')}
    ${h2('When a hosted platform may fit better')}
    ${p('FotoOwl and Kwikpic are full commercial platforms with their own hosting, galleries, and extras like photo selling and branding. If you want a managed gallery product with vendor support and published plans, and you are comfortable with photos hosted on their service, those are worth evaluating directly.')}
    <p class="mt-10 text-[15px] leading-relaxed text-ink-soft">
      See the full workflow in the <a href="/guides/google-drive-event-photo-sharing" class="font-semibold text-accent hover:text-accent-ink">Google Drive sharing guide</a>,
      or the <a href="/for/college-fests" class="font-semibold text-accent hover:text-accent-ink">college-fest walkthrough</a>.
    </p>
    ${cta('Try Hey Me for your event')}`,
});

/* ---- 3. Guide: Google Drive event photo sharing ----------------------- */
const guide = page({
  kicker: 'Guide',
  h1: 'How to share Google Drive event photos with selfie search',
  lede:
    'You already dumped the fest photos into a Google Drive folder. This guide shows how to turn that folder into selfie search, so each person gets only their photos — without moving the album off Drive or asking anyone to make an account.',
  content: `
    ${h2('What you need before you start')}
    <ul class="mt-4 grid gap-2 text-[16px] leading-relaxed text-ink-soft">
      <li class="flex gap-2"><span class="text-accent">•</span> A Google Drive folder containing the event photos.</li>
      <li class="flex gap-2"><span class="text-accent">•</span> A Google account to sign in as the event organizer.</li>
      <li class="flex gap-2"><span class="text-accent">•</span> A laptop or desktop with a modern browser for the processing step (it runs on your machine).</li>
      <li class="flex gap-2"><span class="text-accent">•</span> Attendees with a phone or laptop camera — that is all they need.</li>
    </ul>
    ${h2('Step by step')}
    ${steps([
      ['Select the Drive folder', 'As the organizer, create the event and connect the Google Drive folder that holds the photos. Access is read-only; the originals never leave your Drive.'],
      ['Process the photos into face measurements', 'Hey Me detects each face, aligns it, and turns it into a numeric face vector. This heavy step runs in your browser (via onnxruntime-web), so it uses your computer rather than a paid server. Only the vectors are stored, in Supabase (pgvector) — not the images.'],
      ['Publish and share the QR or link', 'When processing finishes, publish the event. You get a shareable link and a QR code to print or post.'],
      ['Attendees search with three selfies', 'Each attendee opens the link, accepts the privacy notice, and takes three live selfies. Their selfies are embedded and compared, by cosine similarity, only against this event’s vectors.'],
      ['Matches are delivered privately', 'Each person sees and downloads the photos they are in. A matched photo is streamed from your Drive to that one person’s session, which expires after a couple of hours.'],
    ])}
    ${h2('How the photo and face-data flows work')}
    ${p('Two things are kept deliberately separate. The <strong>original photos</strong> stay in the organizer’s Google Drive the entire time; Hey Me reads them to find matches and streams a match to the person who searched, then that access expires. The <strong>face data</strong> is temporary: event vectors are biometric measurements (not images) that are deleted when the event expires or is deleted, and attendee selfies are never written to disk — they live in memory for one search and are discarded.')}
    ${p('Because every search is scoped to a single event, one person’s selfies are never compared against another event’s photos, and there are no participant accounts, search history, or cross-event tracking.')}
    <p class="mt-10 text-[15px] leading-relaxed text-ink-soft">
      Ready to set one up? See the <a href="/for/college-fests" class="font-semibold text-accent hover:text-accent-ink">organizer walkthrough for fests and hackathons</a>,
      or run the whole thing yourself from the <a href="/open-source" class="font-semibold text-accent hover:text-accent-ink">open-source project</a>.
    </p>
    ${cta('Turn your Drive folder into selfie search')}`,
});

/* ---- 4. Open source --------------------------------------------------- */
const openSource = page({
  kicker: 'Open source',
  h1: 'Open-source event photo finder with Google Drive',
  lede:
    'Hey Me is an open-source event photo finder: guests take three selfies and get the photos they are in, straight from the organizer’s Google Drive. The application code is free and MIT-licensed — read it, run it, or fork it.',
  content: `
    <div class="mt-8 flex flex-wrap gap-3">
      <a href="${REPO}" target="_blank" rel="noreferrer" class="btn btn-primary inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px]">View on GitHub</a>
      <a href="${REPO}/blob/main/LICENSE" target="_blank" rel="noreferrer" class="btn btn-ghost inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px]">MIT License</a>
      <a href="${REPO}/tree/main/docs" target="_blank" rel="noreferrer" class="btn btn-ghost inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px]">Setup docs</a>
    </div>
    ${h2('What it is')}
    ${p('A React + Vite frontend and a Node + Express backend, with Supabase (Postgres, RLS, pgvector, Google OAuth) for data and auth, and the organizer’s Google Drive for photo storage. Face detection and embedding use ONNX models (SCRFD + ArcFace / MobileFaceNet). It runs on free tiers with no Docker.')}
    ${h2('What you need to run it')}
    <ul class="mt-4 grid gap-2 text-[16px] leading-relaxed text-ink-soft">
      <li class="flex gap-2"><span class="text-accent">•</span> Node 22+.</li>
      <li class="flex gap-2"><span class="text-accent">•</span> A Supabase project (apply the SQL in <code class="rounded bg-grape-soft px-1.5 py-0.5 text-[14px] text-grape">supabase/apply_all.sql</code>).</li>
      <li class="flex gap-2"><span class="text-accent">•</span> A Google Drive service account, and Google sign-in configured through Supabase Auth.</li>
      <li class="flex gap-2"><span class="text-accent">•</span> The ONNX face models, fetched once with <code class="rounded bg-grape-soft px-1.5 py-0.5 text-[14px] text-grape">npm run models:download</code>.</li>
    </ul>
    ${p('Configuration lives in <code class="rounded bg-grape-soft px-1.5 py-0.5 text-[14px] text-grape">backend/.env</code> (Supabase + Google) and <code class="rounded bg-grape-soft px-1.5 py-0.5 text-[14px] text-grape">frontend/.env</code> (Supabase URL + anon key). The <a href="' + REPO + '/tree/main/docs" target="_blank" rel="noreferrer" class="font-semibold text-accent hover:text-accent-ink">docs folder</a> covers Supabase, Google OAuth, Drive, Render and DNS setup.')}
    ${h2('Licensing: code vs. model weights')}
    ${p('The Hey Me application code is <strong>free and MIT-licensed</strong>. The pretrained face-recognition <strong>model weights are licensed separately by their authors and are non-commercial / research-licensed</strong> — fine for a controlled pilot, but a permissive model or written rights is needed before a fully public biometric launch. Check the weight licenses in <a href="' + REPO + '/blob/main/docs/MODEL_LICENSES.md" target="_blank" rel="noreferrer" class="font-semibold text-accent hover:text-accent-ink">docs/MODEL_LICENSES.md</a> before deploying.')}
    ${h2('Hosted availability')}
    ${p('There is no public paid hosting. The hosted instance runs as a controlled pilot; to try it, create an event or contact ITADAKI 17. To run your own, clone the repo and follow the setup docs.')}
    <p class="mt-10 text-[15px] leading-relaxed text-ink-soft">
      Not a developer? See <a href="/for/college-fests" class="font-semibold text-accent hover:text-accent-ink">Hey Me for college fests</a>
      or the <a href="/guides/google-drive-event-photo-sharing" class="font-semibold text-accent hover:text-accent-ink">Google Drive sharing guide</a>.
    </p>
    ${cta('Run Hey Me yourself')}`,
});

/* ----------------------------------------------------------------- export */
export const PAGES = [
  {
    path: '/for/college-fests',
    title: 'QR Code Photo Sharing for College Fests & Hackathons | Hey Me',
    description:
      'Share college fest and hackathon photos with one QR or link. Guests take three selfies to find their photos — no account. The album stays in your Google Drive.',
    ogTitle: 'QR code photo sharing for college fests & hackathons',
    ogDescription: 'One link or QR. Guests take three selfies to find their fest photos — no account needed.',
    bodyHtml: forCollegeFests,
  },
  {
    path: '/compare/fotoowl-kwikpic-alternatives',
    title: 'FotoOwl & Kwikpic Alternatives for College Fests | Hey Me',
    description:
      'Hey Me vs FotoOwl vs Kwikpic for college fests: where photos live, guest access, QR sharing and pricing. Photos stay in your Google Drive; no guest account; MIT open source.',
    ogTitle: 'Hey Me vs FotoOwl vs Kwikpic for college fests',
    ogDescription: 'An honest comparison: storage, guest access, QR sharing and pricing. Checked ' + CHECKED + '.',
    bodyHtml: compare,
  },
  {
    path: '/guides/google-drive-event-photo-sharing',
    title: 'How to Share Google Drive Event Photos with Selfie Search | Hey Me',
    description:
      'A step-by-step guide to turning a Google Drive event folder into selfie search: connect the folder, process photos in your browser, share a QR, and let guests find their matches.',
    ogTitle: 'Share Google Drive event photos with selfie search',
    ogDescription: 'Connect a Drive folder, share a QR, and let guests find their photos with three selfies.',
    bodyHtml: guide,
  },
  {
    path: '/open-source',
    title: 'Open-Source Event Photo Finder with Google Drive | Hey Me',
    description:
      'Hey Me is an open-source, MIT-licensed event photo finder using Google Drive and selfie face search. See the GitHub repo, what you need to run it, and the model-weight licensing.',
    ogTitle: 'Open-source event photo finder with Google Drive',
    ogDescription: 'MIT-licensed code, Google Drive storage, selfie face search. Read it, run it, fork it.',
    bodyHtml: openSource,
  },
];
