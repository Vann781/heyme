import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Pill, Logo, Icon, PhotoFrame, Footer, Squiggle, CurvyArrow, Spark, Sparkle, Blob } from '../components/ui.jsx';

/** Pulls an event token out of a pasted HeyMe link or a bare code. */
function parseToken(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/e\/([^/?#\s]+)/);
  return (m ? m[1] : s).trim();
}

// Real event photos the owner provides (see ASSETS.md). Missing files fall back
// to a clean neutral frame, so the layout never shows a broken image.
const COLLAGE = ['/brand/collage/1.jpg', '/brand/collage/2.jpg', '/brand/collage/3.jpg', '/brand/collage/4.jpg'];

export function LandingPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');

  function go(e) {
    e.preventDefault();
    const token = parseToken(code);
    if (token) navigate(`/e/${token}`);
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-left-24 -top-24 h-96 w-96" color="var(--color-grape-soft)" />
      <Blob className="right-[-10rem] top-40 h-[28rem] w-[28rem]" color="#f1e9ff" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-12" />
        <nav className="hidden items-center gap-7 text-[15px] font-semibold text-ink-soft md:flex">
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="/for/college-fests" className="hover:text-ink">For organizers</a>
          <a href="/help" className="hover:text-ink">FAQs</a>
        </nav>
        <Button as="link" to="/login" className="px-5 py-2.5 text-sm">Create an event</Button>
      </header>

      <main className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-6 sm:px-8 lg:grid-cols-2 lg:gap-6 lg:pt-10">
        <div>
          <Pill className="mb-6"><Icon name="camera" className="h-4 w-4 text-accent" /> Event Photo Finder</Pill>
          <h1 className="title text-[clamp(2.4rem,6.4vw,4.2rem)] text-ink">
            Find your event photos with{' '}
            <span className="relative inline-block">
              <span className="marker text-accent">three quick selfies.</span>
              <Squiggle className="absolute -bottom-3 left-0 h-4 w-44" />
            </span>
          </h1>
          <p className="mt-6 max-w-md text-[17px] leading-relaxed text-ink-soft">
            Open your event link, take three quick selfies — front, left and right — and download
            every photo you're in from a college fest, hackathon or any event. No guest account needed.
          </p>

          <form onSubmit={go} className="mt-8 flex max-w-md flex-col gap-3 sm:flex-row">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste your event link…"
              className="min-w-0 flex-1 rounded-full border-[1.5px] border-line-strong bg-surface px-5 py-3 text-[15px] outline-none focus:border-accent" />
            <Button type="submit">Find my photos <Icon name="arrow" className="h-4 w-4" /></Button>
          </form>

          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold text-ink-soft">
            <span className="flex items-center gap-1.5"><Icon name="bolt" className="h-4 w-4 text-accent" /> Super fast</span>
            <span className="flex items-center gap-1.5"><Icon name="lock" className="h-4 w-4 text-accent" /> Private &amp; secure</span>
            <span className="flex items-center gap-1.5"><Icon name="heart" className="h-4 w-4 text-accent" /> Made for events</span>
          </div>
        </div>

        {/* Collage of real event photos (owner-supplied) */}
        <div className="relative mx-auto h-[22rem] w-full max-w-md sm:h-[26rem]">
          <PhotoFrame src={COLLAGE[0]} className="absolute left-4 top-4 w-44 -rotate-6 lift" />
          <PhotoFrame src={COLLAGE[1]} className="absolute right-2 top-0 w-40 rotate-3 lift" />
          <PhotoFrame src={COLLAGE[3]} className="absolute bottom-0 left-0 w-40 -rotate-3 lift" />
          <PhotoFrame src={COLLAGE[2]} className="absolute bottom-6 right-6 w-44 rotate-6 lift" />
          <div className="sticker absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rotate-[-4deg] px-4 py-2 text-sm text-ink">
            Find my event photos! <Sparkle className="inline h-4 w-4" />
          </div>
          <Spark className="absolute left-0 top-1/2 h-7 w-7" />
          <CurvyArrow className="absolute -bottom-2 right-1/3 h-14 w-14" color="var(--color-grape)" />
        </div>
      </main>

      <section id="how" className="relative z-10 mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ['1', 'Open the event link', 'Your organizer shares a HeyMe link or QR for the event.'],
            ['2', 'Snap 3 selfies', 'Front, slightly left, slightly right — taken live with your camera.'],
            ['3', "That's you!", 'Get every photo you appear in, group shots included. Download away.'],
          ].map(([n, h, p]) => (
            <div key={n} className="card lift p-6">
              <div className="title grid h-11 w-11 place-items-center rounded-full bg-accent text-lg text-white">{n}</div>
              <h3 className="title-sm mt-4 text-xl text-ink">{h}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{p}</p>
            </div>
          ))}
        </div>
      </section>

      <Footer />
    </div>
  );
}
