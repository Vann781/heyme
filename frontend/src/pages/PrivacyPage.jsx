import { brand } from '../brand.js';
import { Logo, Footer, Blob } from '../components/ui.jsx';

const SECTIONS = [
  ['What HeyMe is', 'HeyMe helps you find photos of yourself from an event. You take three live selfies, and we match your face against that one event’s photos. Nothing more.'],
  ['Your selfies are never stored', 'The selfies you take exist only in memory while your search runs, and are discarded the moment it finishes. They are never written to disk, never saved to our database, and never uploaded anywhere. The same goes for the face measurements (embeddings) we compute from them to run the search.'],
  ['Original photos stay in Google Drive', 'Event photos remain in the organizer’s own Google Drive. HeyMe reads the connected folder to find faces and temporarily retrieves image bytes to show you your matches — but it never copies the album into its own permanent storage.'],
  ['Event face data is temporary', 'To make searching possible, we keep face measurements of the event’s photos (not the photos) for the life of the event. These are deleted automatically when the event ends, when the organizer deletes it, or on a valid removal request. We do not build a permanent profile of your face or track you across events.'],
  ['Results are private and short-lived', 'The photos a search finds are visible only in that session and expire within about two hours. We don’t keep a permanent history of your searches.'],
  ['What we don’t do', 'No permanent facial profiles. No cross-event tracking. No search history. No advertising trackers. No selling your data. No public face search — you can only find yourself.'],
  ['Your choices', 'You can ask the event’s organizer to remove you from an event, or contact us to request removal of event face data. Organizers can delete an event at any time, which deletes its face data.'],
  ['A note on accuracy', 'Face matching is not perfect. We prefer to miss a photo over showing you someone else’s. If you think a photo was matched to you incorrectly, let the organizer or us know.'],
];

export function PrivacyPage() {
  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-left-24 -top-20 h-80 w-80" color="var(--color-grape-soft)" />
      <header className="relative z-10 mx-auto flex max-w-3xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-10" />
        <a href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">← Home</a>
      </header>

      <main className="relative z-10 mx-auto max-w-3xl px-5 pb-20 sm:px-8">
        <h1 className="title text-[clamp(2.2rem,5vw,3.2rem)] text-ink">Privacy, in plain words</h1>
        <p className="mt-3 text-[15px] text-ink-soft">
          HeyMe is built privacy-first. Here’s exactly what happens to your data.
        </p>

        <div className="mt-8 space-y-4">
          {SECTIONS.map(([h, p]) => (
            <section key={h} className="card p-6">
              <h2 className="title-sm text-xl text-ink">{h}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{p}</p>
            </section>
          ))}
        </div>

        <div className="mt-8 rounded-2xl bg-accent-soft p-6 text-[15px] text-accent">
          Questions or a removal request? Get in touch through{' '}
          <a href={brand.website} target="_blank" rel="noreferrer" className="font-bold underline">{brand.parent} — itadaki17.tech</a>.
        </div>

        <p className="mt-6 text-sm text-muted">{brand.attribution}. This summary is not a substitute for a full legal policy; organizers remain responsible for lawful use of their event photos.</p>
      </main>
      <Footer />
    </div>
  );
}
