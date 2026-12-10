import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { now } from '../lib/perf.js';
import { CameraCapture } from '../components/CameraCapture.jsx';
import { Button, Notice, Spinner, Logo, Icon, Squiggle, Spark, Blob } from '../components/ui.jsx';

const POSES = [
  { key: 'left', label: 'Left', hint: 'Turn your face a little to your left.' },
  { key: 'front', label: 'Front', hint: 'Face the camera with a natural smile.' },
  { key: 'right', label: 'Right', hint: 'Turn your face a little to your right.' },
];

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null);

export function EventLinkPage() {
  const { token } = useParams();
  const navigate = useNavigate();

  const [event, setEvent] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [selfies, setSelfies] = useState({ left: null, front: null, right: null });
  const [consent, setConsent] = useState(false);
  const [cameraPose, setCameraPose] = useState(null);
  const [searching, setSearching] = useState(false);
  const [uploaded, setUploaded] = useState(0);
  const [error, setError] = useState(null);
  // When the participant first opened this link — the start of the "open ->
  // first thumbnail" measurement, read when the results actually paint.
  const eventOpenAt = useRef(now());

  useEffect(() => {
    api.eventByLink(token).then(setEvent).catch((e) => setLoadError(e.message));
  }, [token]);

  const taken = POSES.filter((p) => selfies[p.key]).length;
  const ready = taken === 3 && consent;

  function capture(poseKey, file) {
    setError(null);
    setSelfies((s) => ({ ...s, [poseKey]: file }));
    const order = POSES.map((p) => p.key);
    const next = order.find((k) => k !== poseKey && !selfies[k] && k !== poseKey);
    const remaining = order.filter((k) => k !== poseKey && !selfies[k]);
    setCameraPose(remaining.length ? remaining[0] : null);
  }

  async function findPhotos() {
    const searchTapAt = now();
    setSearching(true);
    setUploaded(0);
    setError(null);
    try {
      const files = POSES.map((p) => selfies[p.key]);
      const body = await api.searchByLink(token, files, { onUploadProgress: setUploaded });
      // The search response now carries the whole gallery payload, so Results
      // can paint without a second fetch. Pass the perf timestamps alongside it.
      navigate(`/results/${body.searchId}`, {
        state: { results: body, perf: { eventOpenAt: eventOpenAt.current, searchTapAt } },
      });
    } catch (e) {
      setError(e.message);
      setSearching(false);
    }
  }

  if (loadError) {
    return (
      <Centered>
        <h1 className="title text-3xl">Hmm, that link didn't work</h1>
        <p className="mt-3 max-w-sm text-[15px] text-ink-soft">{loadError}</p>
        <Button as="link" to="/" className="mt-7">Go home</Button>
      </Centered>
    );
  }

  if (searching) return <SearchingScreen eventName={event?.name} uploaded={uploaded} />;

  if (cameraPose) {
    const pose = POSES.find((p) => p.key === cameraPose);
    const idx = POSES.findIndex((p) => p.key === cameraPose);
    return (
      <CameraCapture
        step={idx + 1}
        total={3}
        label={`${pose.label} — ${pose.hint}`}
        hint={pose.hint}
        onCapture={(file) => capture(cameraPose, file)}
        onClose={() => setCameraPose(null)}
      />
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-left-24 top-10 h-80 w-80" color="var(--color-grape-soft)" />
      <Blob className="-right-24 bottom-0 h-96 w-96" color="#f1e9ff" />

      <header className="relative z-10 mx-auto flex max-w-4xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-10" />
        <a href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">← Find another event</a>
      </header>

      <main className="relative z-10 mx-auto max-w-4xl px-5 pb-24 sm:px-8">
        {/* Event header */}
        <div className="card flex flex-wrap items-center gap-4 p-5">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-grape-soft text-grape">
            <Icon name="camera" className="h-7 w-7" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="title-sm text-2xl text-ink">{event?.name ?? 'Loading…'}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
              {fmtDate(event?.eventDate) && <><Icon name="calendar" className="h-4 w-4" /> {fmtDate(event?.eventDate)} · </>}
              {event ? `${event.photoCount} photos` : ''}
              {event?.availableUntil && <> · available until {fmtDate(event.availableUntil)}</>}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-2 rounded-2xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent">
          <Icon name="lock" className="h-4 w-4 shrink-0" /> Your photos are private and only used to find your event photos.
        </div>

        <div className="relative mt-10 text-center">
          <h2 className="title text-[clamp(1.8rem,4vw,2.6rem)] text-ink">
            Take <span className="text-accent">3 photos</span> of yourself
          </h2>
          <Spark className="absolute -top-2 left-1/2 h-6 w-6 -translate-x-16" />
          <p className="mt-2 text-[15px] text-ink-soft">Front, left and right — taken live, so only you can find you.</p>
        </div>

        {/* Pose cards */}
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {POSES.map((pose) => {
            const file = selfies[pose.key];
            return (
              <PoseCard key={pose.key} pose={pose} file={file} onCapture={() => setCameraPose(pose.key)} />
            );
          })}
        </div>

        {/* Consent */}
        <label className="mt-7 flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-surface p-4">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 h-5 w-5 accent-[#2b5cff]"
          />
          <span className="text-sm leading-relaxed text-ink-soft">
            I agree to let HeyMe use my photos to find my face in this event. My selfies are processed
            temporarily and <span className="font-semibold text-ink">never stored</span>.
          </span>
        </label>

        {error && <div className="mt-5"><Notice tone="warning">{error}</Notice></div>}

        <div className="mt-8 flex flex-col items-center gap-3">
          <Button type="button" disabled={!ready} onClick={findPhotos} className="relative w-full px-8 py-4 text-lg sm:w-auto">
            <Icon name="search" className="h-5 w-5" /> Find my photos <Icon name="arrow" className="h-4 w-4" />
          </Button>
          {!ready && <p className="text-sm text-muted">{taken} of 3 photos taken{!consent && taken === 3 ? ' · accept the notice above' : ''}</p>}
          <Squiggle className="h-4 w-28 opacity-80" />
        </div>

        <p className="mx-auto mt-10 max-w-md text-center text-sm leading-relaxed text-muted">
          Photos are taken with your camera, not uploaded, so HeyMe can only be used to find yourself.
          Nothing is kept after the search runs.
        </p>
      </main>
    </div>
  );
}

function PoseCard({ pose, file, onCapture }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <button type="button" onClick={onCapture} className="card lift group overflow-hidden p-3 text-center">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-grape-soft">
        {preview ? (
          <img src={preview} alt={`${pose.label} selfie`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-grape">
            <svg viewBox="0 0 24 24" className="h-12 w-12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="12" cy="9" r="3.5" /><path d="M5 19c1.5-3.5 12.5-3.5 14 0" strokeLinecap="round" />
            </svg>
          </div>
        )}
        {file && <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Icon name="check" className="h-4 w-4" /></span>}
      </div>
      <p className="title-sm mt-3 text-lg text-ink">{pose.label}</p>
      <p className="mt-0.5 flex items-center justify-center gap-1 text-xs font-semibold text-accent">
        {!file && <Icon name="camera" className="h-3.5 w-3.5" />}{file ? 'Retake' : 'Capture'}
      </p>
    </button>
  );
}

function SearchingScreen({ eventName, uploaded }) {
  const uploadDone = uploaded >= 1;
  const steps = [
    ['Photos uploaded', uploadDone],
    ['Analyzing your face', uploadDone],
    ['Finding matches', false],
  ];
  return (
    <Centered>
      <div className="relative">
        <Spinner className="h-12 w-12" />
        <Spark className="absolute -right-6 -top-4 h-6 w-6" />
      </div>
      <h1 className="title mt-6 text-3xl text-ink">Finding your photos…</h1>
      <p className="mt-2 text-[15px] text-ink-soft">Scanning {eventName ?? 'the event'} and matching you</p>
      <ul className="mt-7 space-y-2.5 text-left text-[15px]">
        {steps.map(([label, done], i) => (
          <li key={label} className="flex items-center gap-3">
            <span className={`grid h-6 w-6 place-items-center rounded-full ${done ? 'bg-[color:var(--color-lime)] text-ink' : 'bg-line text-muted'}`}>
              {done ? '✓' : i + 1}
            </span>
            <span className={done ? 'text-ink' : 'text-muted'}>
              {label}{i === 0 && !uploadDone ? ` · ${Math.round(uploaded * 100)}%` : ''}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-muted">This usually takes a few seconds.</p>
    </Centered>
  );
}

function Centered({ children }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-center">
      <Blob className="-left-20 top-20 h-72 w-72" color="var(--color-grape-soft)" />
      <Blob className="-right-20 bottom-10 h-80 w-80" color="#f1e9ff" />
      <div className="relative z-10 flex flex-col items-center">{children}</div>
    </div>
  );
}
