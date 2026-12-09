import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../services/api.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { Button, Badge, Notice, Spinner, Logo, Icon, Footer, Blob, Spark } from '../components/ui.jsx';

const STATUS = {
  draft: 'Draft',
  source_connected: 'Drive connected',
  indexing: 'Processing',
  ready: 'Ready to publish',
  published: 'Live',
  expired: 'Expired',
  failed: 'Failed',
};

export function AdminPage() {
  const { user, signOut } = useAuth();
  const [org, setOrg] = useState(null);
  const [events, setEvents] = useState([]);
  const [busyWith, setBusyWith] = useState(null);
  const [saEmail, setSaEmail] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(null); // eventId whose panel is open
  const [folderUrl, setFolderUrl] = useState('');
  const [pending, setPending] = useState({});
  const [copied, setCopied] = useState(null);
  const [bp, setBp] = useState({}); // browser-indexing progress, per event
  const timer = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api.adminEvents();
      setOrg(data.organization);
      setEvents(data.events);
      setBusyWith(data.busyWith);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api.driveServiceAccount().then((d) => setSaEmail(d.email)).catch(() => {});
    return () => clearTimeout(timer.current);
  }, [refresh]);

  useEffect(() => {
    if (!busyWith) return undefined;
    timer.current = setTimeout(refresh, 3000);
    return () => clearTimeout(timer.current);
  }, [busyWith, events, refresh]);

  async function run(fn) {
    setError(null);
    try { await fn(); await refresh(); } catch (e) { setError(e.message); }
  }

  async function createEvent(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try { await api.createEvent(title.trim()); setTitle(''); await refresh(); }
    catch (err) { setError(err.message); }
    finally { setCreating(false); }
  }

  async function connect(eventId) {
    setError(null);
    try {
      const res = await api.connectDrive(eventId, folderUrl);
      if (res.verified) { setFolderUrl(''); setOpen(null); setPending((m) => ({ ...m, [eventId]: null })); await refresh(); }
      else setPending((m) => ({ ...m, [eventId]: res }));
    } catch (e) { setError(e.message); }
  }

  function copy(url, id) {
    navigator.clipboard?.writeText(url);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  }

  async function processInBrowser(event) {
    setError(null);
    setBp((m) => ({ ...m, [event.id]: { state: 'loading', message: 'Starting…' } }));
    try {
      const { indexInBrowser } = await import('../lib/indexer.js'); // lazy — keeps ORT out of the main bundle
      await indexInBrowser(event.id, { onProgress: (p) => setBp((m) => ({ ...m, [event.id]: p })) });
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBp((m) => ({ ...m, [event.id]: null }));
    }
  }

  function confirmDelete(event) {
    if (window.confirm(`Delete "${event.name}"? This removes its photo index and link. Your Google Drive originals are untouched.`)) {
      run(() => api.deleteEvent(event.id));
    }
  }

  const totalPhotos = events.reduce((n, e) => n + (e.photoCount || 0), 0);
  const livePhotos = events.filter((e) => e.status === 'published').length;

  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-right-24 -top-10 h-80 w-80" color="var(--color-grape-soft)" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-10" />
        <div className="flex items-center gap-4 text-sm font-semibold text-ink-soft">
          {user?.isAdmin && <a href="/platform" className="text-accent hover:text-accent-ink">Platform</a>}
          <a href="/" className="hover:text-ink">Participant view</a>
          <button onClick={signOut} className="hover:text-ink">Sign out</button>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <h1 className="title text-[clamp(2rem,5vw,3rem)] text-ink">Organizer Dashboard</h1>
        <p className="mt-1 text-[15px] text-ink-soft">Create events, share the link, and let everyone find their photos instantly.</p>

        {/* Stat cards */}
        <div className="mt-7 grid gap-4 sm:grid-cols-3">
          <form onSubmit={createEvent} className="card p-5 sm:col-span-1">
            <div className="title-sm flex items-center gap-2 text-lg text-ink"><Icon name="plus" className="h-5 w-5 text-accent" /> Create event</div>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event name"
              className="mt-3 w-full rounded-full border-[1.5px] border-line-strong bg-page px-4 py-2.5 text-sm outline-none focus:border-accent" />
            <Button type="submit" disabled={creating || !title.trim()} className="mt-3 w-full px-4 py-2.5 text-sm">
              {creating ? 'Adding…' : 'Create'}
            </Button>
          </form>
          <Stat icon="ticket" label="Live events" value={livePhotos} sub={`${events.length} total`} />
          <Stat icon="image" label="Total photos" value={totalPhotos.toLocaleString()} sub="across all events" />
        </div>

        <p className="mt-5 text-sm text-muted">
          Tip: set your event's Drive folder to <span className="text-ink">Anyone with the link → Viewer</span>, then just paste the link.
          {saEmail && <> Private folder? Share it with <span className="select-all font-semibold text-ink">{saEmail}</span> instead.</>}
        </p>
        {error && <div className="mt-5"><Notice tone="warning">{error}</Notice></div>}
        {loading && <p className="mt-6 flex items-center gap-2.5 text-muted"><Spinner /> Loading</p>}

        {/* Events */}
        <h2 className="title-sm mt-10 flex items-center gap-2 text-xl text-ink"><Icon name="calendar" className="h-5 w-5" /> Your events</h2>
        {!loading && events.length === 0 && <p className="mt-4 text-[15px] text-ink-soft">No events yet — create your first one above.</p>}

        <ul className="mt-4 space-y-3">
          {events.map((event) => {
            const p = pending[event.id];
            const isOpen = open === event.id;
            return (
              <li key={event.id} className="card overflow-hidden">
                <div className="flex flex-wrap items-center gap-4 p-4">
                  <div className="grid h-12 w-12 place-items-center rounded-xl bg-grape-soft text-grape"><Icon name="calendar" className="h-6 w-6" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[15px] font-bold text-ink">{event.name}</p>
                      <Badge status={event.status}>{STATUS[event.status] ?? event.status}</Badge>
                    </div>
                    {bp[event.id] ? (
                      <p className="mt-0.5 text-sm font-semibold text-accent">
                        {bp[event.id].state === 'loading'
                          ? bp[event.id].message
                          : `Processing on your device · ${bp[event.id].processed ?? 0}/${bp[event.id].total ?? '…'} · ${bp[event.id].faces ?? 0} faces`}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-sm text-muted">
                        {event.photoCount > 0 ? <>{event.photoCount} photos · {event.faceCount} faces</> : 'No photos yet'}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!event.drive?.connected && event.status !== 'published' && (
                      <Button variant="ghost" className="px-4 py-2 text-sm" onClick={() => { setOpen(isOpen ? null : event.id); setFolderUrl(''); }}>Connect Drive</Button>
                    )}
                    {event.drive?.verified && !['ready', 'published'].includes(event.status) && !bp[event.id] && (
                      <Button variant="ghost" className="px-4 py-2 text-sm" disabled={Object.values(bp).some(Boolean)} onClick={() => processInBrowser(event)}>Process photos</Button>
                    )}
                    {bp[event.id] && <Spinner />}
                    {event.status === 'ready' && <Button className="px-4 py-2 text-sm" onClick={() => run(() => api.publishEvent(event.id))}>Publish</Button>}
                    {event.status === 'published' && <Button variant="ghost" className="flex items-center gap-1.5 px-4 py-2 text-sm" onClick={() => setOpen(isOpen ? null : event.id)}><Icon name="link" className="h-4 w-4" /> Share &amp; manage</Button>}
                    <button title="Delete event" onClick={() => confirmDelete(event)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-[#ffe9e6] hover:text-[#c0362c]">
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /></svg>
                    </button>
                  </div>
                </div>

                {/* Connect Drive panel */}
                {isOpen && !event.drive?.connected && (
                  <div className="border-t border-line bg-page/60 p-4">
                    <p className="mb-2 text-sm text-muted">
                      Paste your Google Drive folder link. Make sure it's set to <span className="font-semibold text-ink">Anyone with the link → Viewer</span> (or share it with the HeyMe account).
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input value={folderUrl} onChange={(e) => setFolderUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/…"
                        className="min-w-0 flex-1 rounded-full border-[1.5px] border-line-strong bg-surface px-4 py-2.5 text-sm outline-none focus:border-accent" />
                      <Button className="px-5 py-2.5 text-sm" onClick={() => connect(event.id)}>Connect</Button>
                    </div>
                    {p?.needsAccess && (
                      <p className="mt-3 text-sm text-[#b23a30]">
                        HeyMe can't open that folder yet. In Drive, set it to <span className="font-semibold">Anyone with the link (Viewer)</span>
                        {p.serviceAccountEmail && <> — or share it with <span className="select-all font-semibold">{p.serviceAccountEmail}</span></>} — then Connect again.
                      </p>
                    )}
                    {p?.marker && (
                      <div className="mt-3 text-sm text-ink-soft">
                        <p>{p.instructions}</p>
                        <Button variant="ghost" className="mt-2 px-4 py-2 text-sm" onClick={() => run(async () => { await api.verifyDrive(event.id); setOpen(null); })}>I've added it — verify</Button>
                      </div>
                    )}
                  </div>
                )}

                {/* Share panel */}
                {isOpen && event.status === 'published' && event.shareUrl && (
                  <div className="flex flex-wrap items-center gap-6 border-t border-line bg-page/60 p-5">
                    <div className="rounded-2xl bg-white p-3 shadow-sm">
                      <QRCodeSVG value={event.shareUrl} size={108} bgColor="#ffffff" fgColor="#16141b" level="M" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="title-sm text-ink">Share this event</p>
                      <p className="mt-1 text-sm text-muted">Anyone with this link can find their own photos.</p>
                      <div className="mt-3 flex max-w-md items-center gap-2 rounded-full border border-line bg-surface px-4 py-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{event.shareUrl}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button className="flex items-center gap-1.5 px-5 py-2 text-sm" onClick={() => copy(event.shareUrl, event.id)}>
                          <Icon name={copied === event.id ? 'check' : 'link'} className="h-4 w-4" /> {copied === event.id ? 'Copied!' : 'Copy link'}
                        </Button>
                        <Button as="a" variant="ghost" href={event.shareUrl} target="_blank" rel="noreferrer" className="px-5 py-2 text-sm">Preview →</Button>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3 text-sm">
                        <button className="font-semibold text-ink-soft hover:text-ink" disabled={Object.values(bp).some(Boolean)} onClick={() => processInBrowser(event)}>Re-sync photos</button>
                        <span className="text-line-strong">·</span>
                        <button className="font-semibold text-ink-soft hover:text-ink" onClick={() => run(() => api.extendEvent(event.id, 15))}>Extend +15 days</button>
                        <span className="text-line-strong">·</span>
                        <button className="font-semibold text-ink-soft hover:text-ink" onClick={() => run(() => api.unpublishEvent(event.id))}>Unpublish</button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <p className="mt-10 max-w-lg text-sm leading-relaxed text-muted">
          Photos stay in your Google Drive. HeyMe reads the connected folder to find faces, keeps only
          face data (which expires with the event), and never copies your albums.
        </p>
      </main>
      <Footer />
    </div>
  );
}

function Stat({ icon, label, value, sub }) {
  return (
    <div className="card relative p-5">
      <Spark className="absolute right-4 top-4 h-4 w-4 opacity-60" />
      <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name={icon} /></div>
      <div className="title mt-3 text-3xl text-ink">{value}</div>
      <div className="text-sm font-semibold text-ink-soft">{label}</div>
      <div className="text-xs text-muted">{sub}</div>
    </div>
  );
}
