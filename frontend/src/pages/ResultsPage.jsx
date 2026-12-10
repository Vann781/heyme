import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { logFirstThumbnail } from '../lib/perf.js';
import { Button, Spinner, Logo, Icon, Footer, Squiggle, Spark, Blob } from '../components/ui.jsx';

function useCountdown(expiresAt) {
  const [left, setLeft] = useState('');
  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => {
      const ms = new Date(expiresAt) - new Date();
      if (ms <= 0) return setLeft('expired');
      const m = Math.floor(ms / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      setLeft(`${m}:${String(s).padStart(2, '0')}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  return left;
}

export function ResultsPage() {
  const { searchId } = useParams();
  const location = useLocation();
  // The search response carries the full gallery, handed over via router state,
  // so on the happy path the grid paints immediately with no second fetch.
  const [results, setResults] = useState(() => location.state?.results ?? null);
  const [error, setError] = useState(null);
  const [viewing, setViewing] = useState(null);
  const downloadFrame = useRef(null);
  const perfLogged = useRef(false);
  const left = useCountdown(results?.expiresAt);

  useEffect(() => {
    // Only fetch for a refresh or a direct link — otherwise we already have it.
    if (results) return;
    api.results(searchId).then(setResults).catch((e) => setError(e.message));
  }, [searchId, results]);

  function onFirstThumbnail() {
    if (perfLogged.current) return;
    perfLogged.current = true;
    logFirstThumbnail(location.state?.perf);
  }

  function downloadAll() {
    if (!results) return;
    results.photos.forEach((p, i) => {
      setTimeout(() => {
        const a = document.createElement('a');
        a.href = api.downloadUrl(searchId, p.id);
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
  }

  if (error) {
    return (
      <Shell>
        <h1 className="title text-3xl text-ink">This link has expired</h1>
        <p className="mt-3 max-w-sm text-[15px] text-ink-soft">{error}</p>
        <Button as="link" to="/" className="mt-7">Find my photos again</Button>
      </Shell>
    );
  }
  if (!results) return <Shell><Spinner className="h-10 w-10" /><p className="mt-4 text-muted">Loading your photos…</p></Shell>;

  const { photos, event } = results;

  if (photos.length === 0) {
    return (
      <Shell>
        <img src="/brand/illustration.jpg" alt="" className="mb-5 w-64 max-w-full rounded-2xl shadow-sm" />
        <h1 className="title text-3xl text-ink">No photos found… yet</h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          We compared your selfies against every face in {event.name} and didn't find a match. You may
          not be in these photos, or your face was too small or blurry to read. Try again somewhere brighter!
        </p>
        <Button as="link" to="/" className="mt-7">Try again</Button>
      </Shell>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <iframe ref={downloadFrame} title="dl" className="hidden" />
      <Blob className="-left-24 top-10 h-80 w-80" color="var(--color-grape-soft)" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-10" />
        <a href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">← Find another event</a>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-1 text-sm font-semibold text-muted">{event.name}</div>
            <h1 className="title text-[clamp(2.2rem,5vw,3.4rem)] text-ink">
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'} of{' '}
              <span className="relative inline-block"><span className="marker text-accent">you</span>
                <Squiggle className="absolute -bottom-2 left-0 h-3 w-16" /></span> <Spark className="inline h-7 w-7" />
            </h1>
          </div>
          <div className="flex items-center gap-3">
            {left && left !== 'expired' && (
              <span className="pill flex items-center gap-1.5 px-4 py-2 text-sm text-ink-soft"><Icon name="clock" className="h-4 w-4" /> Expires in {left}</span>
            )}
            <Button type="button" onClick={downloadAll}><Icon name="download" className="h-4 w-4" /> Download all ({photos.length})</Button>
          </div>
        </div>

        <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo, i) => (
            <li key={photo.id} className={`polaroid lift group ${i % 3 === 0 ? '-rotate-1' : i % 3 === 1 ? 'rotate-1' : ''}`}>
              <button type="button" onClick={() => setViewing(photo)} className="block aspect-square w-full overflow-hidden rounded bg-grape-soft">
                <img
                  src={api.previewUrl(searchId, photo.id)}
                  alt=""
                  // Rush the first thumbnail; let the rest stream in lazily.
                  fetchpriority={i === 0 ? 'high' : undefined}
                  loading={i === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  onLoad={i === 0 ? onFirstThumbnail : undefined}
                  className="h-full w-full object-cover"
                />
              </button>
              <a href={api.downloadUrl(searchId, photo.id)} className="mt-2 flex items-center justify-center gap-1 text-xs font-semibold text-accent opacity-0 transition-opacity group-hover:opacity-100 max-sm:opacity-100">
                <Icon name="download" className="h-3.5 w-3.5" /> Download
              </a>
            </li>
          ))}
        </ul>

        <p className="mt-10 flex items-center justify-center gap-2 text-sm text-muted">
          <Icon name="lock" className="h-4 w-4" /> Your photos are private and only visible to you. They're deleted when this session expires.
        </p>
      </main>

      <Footer />

      {viewing && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-ink/90 p-4" onClick={() => setViewing(null)} role="presentation">
          <img src={api.photoUrl(searchId, viewing.id)} alt="" className="max-h-[80vh] w-auto max-w-full rounded-xl object-contain" />
          <div className="mt-5 flex items-center gap-4">
            <Button as="a" href={api.downloadUrl(searchId, viewing.id)} onClick={(e) => e.stopPropagation()}><Icon name="download" className="h-4 w-4" /> Download</Button>
            <button type="button" className="text-sm font-semibold text-white/70 hover:text-white">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Shell({ children }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-center">
      <Blob className="-left-20 top-20 h-72 w-72" color="var(--color-grape-soft)" />
      <Blob className="-right-20 bottom-10 h-80 w-80" color="#f1e9ff" />
      <div className="relative z-10 flex flex-col items-center">{children}</div>
    </div>
  );
}
