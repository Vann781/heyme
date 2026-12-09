import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { brand } from '../brand.js';
import { Button, Pill, Logo, Squiggle, CurvyArrow, Spark, Sparkle, Blob } from '../components/ui.jsx';

/** Pulls an event token out of a pasted HeyMe link or a bare code. */
function parseToken(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/e\/([^/?#\s]+)/);
  return (m ? m[1] : s).trim();
}

const POLAROIDS = [
  { grad: 'from-[#ffd36e] to-[#ff7eb3]', rot: '-rotate-6', emoji: '✌️' },
  { grad: 'from-[#6ea8ff] to-[#8b7ff0]', rot: 'rotate-3', emoji: '🎤' },
  { grad: 'from-[#b6f36e] to-[#2b5cff]', rot: 'rotate-6', emoji: '🎉' },
  { grad: 'from-[#ff9a6e] to-[#ffd36e]', rot: '-rotate-3', emoji: '📸' },
];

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

      {/* Nav */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-9" />
        <nav className="hidden items-center gap-7 text-[15px] font-semibold text-ink-soft md:flex">
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="/login" className="hover:text-ink">For organizers</a>
          <a href="/help" className="hover:text-ink">FAQs</a>
        </nav>
        <Button as="link" variant="primary" to="/login" className="px-5 py-2.5 text-sm">Create an event</Button>
      </header>

      {/* Hero */}
      <main className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-6 sm:px-8 lg:grid-cols-2 lg:gap-6 lg:pt-10">
        <div>
          <Pill className="mb-6"><span>📸</span> Event Photo Finder</Pill>
          <h1 className="title text-[clamp(2.6rem,7vw,4.6rem)] text-ink">
            Find your <br className="hidden sm:block" />event photos{' '}
            <span className="relative inline-block">
              <span className="marker text-accent">fast.</span>
              <Squiggle className="absolute -bottom-3 left-0 h-4 w-28" />
            </span>
          </h1>
          <p className="mt-6 max-w-md text-[17px] leading-relaxed text-ink-soft">
            Take three quick photos of yourself — front, left and right — and grab every photo you're
            in from the event album in seconds.
          </p>

          <form onSubmit={go} className="mt-8 flex max-w-md flex-col gap-3 sm:flex-row">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Paste your event link…"
              className="min-w-0 flex-1 rounded-full border-[1.5px] border-line-strong bg-surface px-5 py-3 text-[15px] outline-none focus:border-accent"
            />
            <Button type="submit">Find my photos →</Button>
          </form>

          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold text-ink-soft">
            <span className="flex items-center gap-1.5">⚡ Super fast</span>
            <span className="flex items-center gap-1.5">🔒 Private &amp; secure</span>
            <span className="flex items-center gap-1.5">💙 Made for events</span>
          </div>
        </div>

        {/* Collage */}
        <div className="relative mx-auto h-[22rem] w-full max-w-md sm:h-[26rem]">
          <div className={`polaroid absolute left-6 top-4 w-40 sm:w-48 ${POLAROIDS[0].rot} lift`}>
            <div className={`flex h-40 items-center justify-center rounded bg-gradient-to-br ${POLAROIDS[0].grad} text-5xl sm:h-48`}>{POLAROIDS[0].emoji}</div>
          </div>
          <div className={`polaroid absolute right-2 top-0 w-36 sm:w-44 ${POLAROIDS[1].rot} lift`}>
            <div className={`flex h-36 items-center justify-center rounded bg-gradient-to-br ${POLAROIDS[1].grad} text-5xl sm:h-44`}>{POLAROIDS[1].emoji}</div>
          </div>
          <div className={`polaroid absolute bottom-0 left-0 w-36 sm:w-44 ${POLAROIDS[3].rot} lift`}>
            <div className={`flex h-36 items-center justify-center rounded bg-gradient-to-br ${POLAROIDS[3].grad} text-5xl sm:h-44`}>{POLAROIDS[3].emoji}</div>
          </div>
          <div className={`polaroid absolute bottom-6 right-6 w-40 sm:w-48 ${POLAROIDS[2].rot} lift`}>
            <div className={`flex h-40 items-center justify-center rounded bg-gradient-to-br ${POLAROIDS[2].grad} text-5xl sm:h-48`}>{POLAROIDS[2].emoji}</div>
          </div>
          <div className="sticker absolute right-1/2 top-1/2 z-20 -translate-y-1/2 translate-x-1/2 rotate-[-4deg] px-4 py-2 text-sm text-ink">
            Find my event photos! <Sparkle className="inline h-4 w-4" />
          </div>
          <Spark className="absolute left-2 top-1/2 h-7 w-7" />
          <CurvyArrow className="absolute -bottom-2 right-1/3 h-14 w-14 text-grape" color="var(--color-grape)" />
        </div>
      </main>

      {/* How it works */}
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

      <footer className="relative z-10 border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-sm text-muted sm:flex-row sm:px-8">
          <span>{brand.attribution} · Oh hey, that's me!</span>
          <a href="/help" className="font-semibold hover:text-ink">Help &amp; contact</a>
        </div>
      </footer>
    </div>
  );
}
