import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
import { Button, Notice, Screen, Spinner } from '../components/Screen.jsx';

const STATUS_TEXT = {
  draft: 'Draft',
  source_connected: 'Drive connected',
  indexing: 'Processing',
  ready: 'Ready to publish',
  published: 'Published',
  archived: 'Archived',
  expired: 'Expired',
};

export function AdminPage() {
  const [org, setOrg] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await api.adminEvents();
      setOrg(data.organization);
      setEvents(data.events);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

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

  async function publish(eventId) {
    try {
      await api.publishEvent(eventId);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Screen
      width="wide"
      title="Your events"
      subtitle={org ? org.name : 'Create an event, connect its photos, then publish it.'}
      back={
        <Link to="/events" className="text-sm text-muted hover:text-ink">
          Participant view
        </Link>
      }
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

      {error && (
        <div className="mt-5">
          <Notice tone="warning">{error}</Notice>
        </div>
      )}

      {loading && (
        <p className="mt-6 flex items-center gap-2.5 text-[15px] text-muted">
          <Spinner /> Loading
        </p>
      )}

      {!loading && events.length === 0 && (
        <p className="mt-8 text-[15px] text-ink-soft">No events yet. Create your first one above.</p>
      )}

      <ul className="-mx-3 mt-6">
        {events.map((event) => (
          <li key={event.id} className="border-b border-line last:border-b-0">
            <div className="flex items-center gap-4 px-3 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px]">{event.name}</p>
                <p className="mt-0.5 text-sm text-muted">
                  {STATUS_TEXT[event.status] ?? event.status}
                  {event.photoCount > 0 && <> · {event.photoCount} photos, {event.faceCount} faces</>}
                </p>
              </div>

              {event.status !== 'published' ? (
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => publish(event.id)}
                  className="shrink-0 px-3 py-1.5 text-sm"
                >
                  Publish
                </Button>
              ) : (
                <span className="shrink-0 text-sm text-muted">Live</span>
              )}
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-10 max-w-lg text-sm leading-relaxed text-muted">
        Photo processing runs in the HeyMe indexer on your own computer against your
        connected Google Drive folder. Connecting Drive and indexing are set up next.
      </p>
    </Screen>
  );
}
