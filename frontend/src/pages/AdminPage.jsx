import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
import { Button, Notice, Screen, Spinner } from '../components/Screen.jsx';

const STATUS_TEXT = {
  draft: 'Draft',
  source_connected: 'Drive connected',
  indexing: 'Processing photos',
  ready: 'Ready to publish',
  published: 'Published',
  archived: 'Archived',
  expired: 'Expired',
};

export function AdminPage() {
  const [org, setOrg] = useState(null);
  const [events, setEvents] = useState([]);
  const [busyWith, setBusyWith] = useState(null);
  const [saEmail, setSaEmail] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);

  // Per-event Drive-connect UI state.
  const [connectFor, setConnectFor] = useState(null);
  const [folderUrl, setFolderUrl] = useState('');
  const [connectResult, setConnectResult] = useState({}); // { [eventId]: {marker, instructions} }
  const [acting, setActing] = useState(null);
  const timer = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api.adminEvents();
      setOrg(data.organization);
      setEvents(data.events);
      setBusyWith(data.busyWith);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api.driveServiceAccount().then((d) => setSaEmail(d.email)).catch(() => {});
    return () => clearTimeout(timer.current);
  }, [refresh]);

  // Poll while something is processing.
  useEffect(() => {
    if (!busyWith) return undefined;
    timer.current = setTimeout(refresh, 3000);
    return () => clearTimeout(timer.current);
  }, [busyWith, events, refresh]);

  async function run(label, fn) {
    setActing(label);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setActing(null);
    }
  }

  async function createEvent(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await api.createEvent(title.trim());
      setTitle('');
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  async function connect(eventId) {
    setError(null);
    try {
      const res = await api.connectDrive(eventId, folderUrl);
      if (res.verified) {
        setConnectFor(null);
        setFolderUrl('');
        await refresh();
      } else {
        setConnectResult((m) => ({ ...m, [eventId]: res }));
      }
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Screen
      width="wide"
      title="Your events"
      subtitle={org ? org.name : 'Create an event, connect its Google Drive photos, then publish.'}
      back={<Link to="/events" className="text-sm text-muted hover:text-ink">Participant view</Link>}
    >
      <form onSubmit={createEvent} className="flex gap-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New event name"
          className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3 py-2 text-[15px] outline-none focus:border-muted"
        />
        <Button type="submit" disabled={creating || !title.trim()}>
          {creating ? 'Adding…' : 'Create event'}
        </Button>
      </form>

      {saEmail && (
        <p className="mt-4 text-sm text-muted">
          Share each event's Drive folder (as <span className="text-ink">Viewer</span>) with{' '}
          <span className="select-all font-medium text-ink">{saEmail}</span>
        </p>
      )}

      {error && <div className="mt-5"><Notice tone="warning">{error}</Notice></div>}
      {loading && <p className="mt-6 flex items-center gap-2.5 text-[15px] text-muted"><Spinner /> Loading</p>}
      {!loading && events.length === 0 && (
        <p className="mt-8 text-[15px] text-ink-soft">No events yet. Create your first one above.</p>
      )}

      <ul className="-mx-3 mt-6">
        {events.map((event) => {
          const pending = connectResult[event.id];
          return (
            <li key={event.id} className="border-b border-line last:border-b-0 px-3 py-4">
              <div className="flex items-center gap-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px]">{event.name}</p>
                  <p className="mt-0.5 text-sm text-muted">
                    {STATUS_TEXT[event.status] ?? event.status}
                    {event.photoCount > 0 && <> · {event.photoCount} photos, {event.faceCount} faces</>}
                    {event.status === 'indexing' && event.progress?.total != null && (
                      <> · {event.progress.processed}/{event.progress.total}</>
                    )}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {!event.drive?.connected && event.status !== 'published' && (
                    <Button variant="secondary" type="button" className="px-3 py-1.5 text-sm"
                      onClick={() => { setConnectFor(connectFor === event.id ? null : event.id); setFolderUrl(''); }}>
                      Connect Drive
                    </Button>
                  )}
                  {event.drive?.verified && !['indexing', 'ready', 'published'].includes(event.status) && (
                    <Button variant="secondary" type="button" className="px-3 py-1.5 text-sm"
                      disabled={busyWith !== null || acting === `idx-${event.id}`}
                      onClick={() => run(`idx-${event.id}`, () => api.indexEvent(event.id))}>
                      Process photos
                    </Button>
                  )}
                  {event.status === 'ready' && (
                    <Button variant="secondary" type="button" className="px-3 py-1.5 text-sm"
                      onClick={() => run(`pub-${event.id}`, () => api.publishEvent(event.id))}>
                      Publish
                    </Button>
                  )}
                  {event.status === 'indexing' && <Spinner />}
                  {event.status === 'published' && <span className="text-sm text-muted">Live</span>}
                </div>
              </div>

              {connectFor === event.id && (
                <div className="mt-3 rounded-md border border-line bg-surface p-3">
                  <div className="flex gap-2">
                    <input
                      value={folderUrl}
                      onChange={(e) => setFolderUrl(e.target.value)}
                      placeholder="Paste the Google Drive folder link"
                      className="min-w-0 flex-1 rounded-md border border-line-strong bg-page px-3 py-2 text-sm outline-none focus:border-muted"
                    />
                    <Button type="button" className="px-3 py-1.5 text-sm" onClick={() => connect(event.id)}>
                      Connect
                    </Button>
                  </div>
                  {pending && (
                    <div className="mt-3 text-sm text-ink-soft">
                      <p>{pending.instructions}</p>
                      <Button variant="secondary" type="button" className="mt-2 px-3 py-1.5 text-sm"
                        onClick={() => run(`ver-${event.id}`, async () => { await api.verifyDrive(event.id); setConnectFor(null); })}>
                        I've added it — verify
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-10 max-w-lg text-sm leading-relaxed text-muted">
        Photos stay in your Google Drive. HeyMe reads the connected folder to find faces, keeps only
        the face data, and never copies your albums.
      </p>
    </Screen>
  );
}
