import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { Button, Notice, Spinner, Logo, Icon, Footer, Blob } from '../components/ui.jsx';

export function PlatformPage() {
  const { signOut } = useAuth();
  const [stats, setStats] = useState(null);
  const [orgs, setOrgs] = useState([]);
  const [settings, setSettings] = useState({});
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [s, o, f] = await Promise.all([api.platformStats(), api.platformOrgs(), api.platformSettings()]);
      setStats(s); setOrgs(o); setSettings(f); setError(null);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function toggleSetting(key, value) {
    try { await api.setPlatformSetting(key, value); await refresh(); } catch (e) { setError(e.message); }
  }
  async function suspend(orgId, suspended) {
    try { await api.suspendOrg(orgId, suspended); await refresh(); } catch (e) { setError(e.message); }
  }

  const STATS = stats ? [
    ['Organizations', stats.organizations], ['Events', stats.events], ['Live events', stats.publishedEvents],
    ['Face records', stats.faceRecords], ['Search sessions', stats.searchSessions], ['Accounts', stats.accounts],
  ] : [];

  const searchOn = settings.search_enabled !== false;
  const regOn = settings.registration_enabled !== false;

  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-right-24 -top-10 h-80 w-80" color="var(--color-grape-soft)" />
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <div className="flex items-center gap-3"><Logo className="h-9" /><span className="pill px-3 py-1 text-xs">Super admin</span></div>
        <div className="flex items-center gap-4 text-sm font-semibold text-ink-soft">
          <a href="/organizer" className="hover:text-ink">Organizer view</a>
          <button onClick={signOut} className="hover:text-ink">Sign out</button>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <h1 className="title text-[clamp(2rem,5vw,3rem)] text-ink">Platform control</h1>
        {error && <div className="mt-5"><Notice tone="warning">{error}</Notice></div>}
        {loading && <p className="mt-6 flex items-center gap-2.5 text-muted"><Spinner /> Loading</p>}

        {/* Stats */}
        <div className="mt-7 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {STATS.map(([label, value]) => (
            <div key={label} className="card p-4">
              <div className="title text-3xl text-ink">{Number(value).toLocaleString()}</div>
              <div className="text-xs font-semibold text-muted">{label}</div>
            </div>
          ))}
        </div>

        {/* Emergency controls */}
        <h2 className="title-sm mt-10 text-xl text-ink">Emergency controls</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Toggle label="Biometric search" desc="Master switch for all participant searches." on={searchOn}
            onToggle={() => toggleSetting('search_enabled', !searchOn)} />
          <Toggle label="New event creation" desc="Allow organizers to create events." on={regOn}
            onToggle={() => toggleSetting('registration_enabled', !regOn)} />
        </div>

        {/* Organizations */}
        <h2 className="title-sm mt-10 text-xl text-ink">Organizations</h2>
        <ul className="mt-3 space-y-2">
          {orgs.map((o) => (
            <li key={o.id} className="card flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold text-ink">{o.name}</p>
                <p className="text-sm text-muted">{o.status === 'suspended' ? 'Suspended' : 'Active'} · {new Date(o.createdAt).toLocaleDateString()}</p>
              </div>
              <Button variant={o.status === 'suspended' ? 'primary' : 'ghost'} className="px-4 py-2 text-sm"
                onClick={() => suspend(o.id, o.status !== 'suspended')}>
                {o.status === 'suspended' ? 'Reinstate' : 'Suspend'}
              </Button>
            </li>
          ))}
          {!loading && orgs.length === 0 && <p className="text-[15px] text-ink-soft">No organizations yet.</p>}
        </ul>

        <p className="mt-8 text-sm text-muted">Super-admin sees only aggregate counters and controls — never participant photos or raw biometric data.</p>
      </main>
      <Footer />
    </div>
  );
}

function Toggle({ label, desc, on, onToggle }) {
  return (
    <div className="card flex items-center justify-between gap-4 p-4">
      <div>
        <p className="text-[15px] font-bold text-ink">{label}</p>
        <p className="text-sm text-muted">{desc}</p>
      </div>
      <button onClick={onToggle} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-1'}`} />
      </button>
    </div>
  );
}
