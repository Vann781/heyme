import { brand } from '../brand.js';
import { Logo, Footer, Blob } from '../components/ui.jsx';

const FAQS = [
  ['Why three photos instead of one?', 'Event photos catch you mid-laugh, side-on, half in shadow. One selfie only recognizes one version of you. Three angles cover far more of them, finds more of your photos, and makes it far less likely someone else is matched as you.'],
  ['It says no photos were found', 'Either you’re not in that event’s photos, or your face was too small or blurred to read — group shots from a distance are hard. WhatsApp-forwarded photos are compressed so heavily that faces can be too small for any software.'],
  ['Why can’t I upload a photo I already have?', 'Selfies are taken live with your camera when you search, so HeyMe can only be used to find yourself — not to look someone else up. You’ll need a device with a camera and to allow access the first time.'],
  ['Are my selfies kept?', 'No. They exist in memory while the search runs and are dropped afterwards — never written to disk, never stored, never uploaded.'],
  ['Can other people see my photos?', 'No. Results belong to your session and the link stops working after a couple of hours. The organizer’s Drive folder is never shared.'],
  ['I don’t have the event link', 'Ask the event organizer — they share a HeyMe link or QR code once the photos are processed.'],
];

export function HelpPage() {
  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-right-24 -top-20 h-80 w-80" color="var(--color-grape-soft)" />
      <header className="relative z-10 mx-auto flex max-w-3xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-10" />
        <a href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">← Home</a>
      </header>

      <main className="relative z-10 mx-auto max-w-3xl px-5 pb-20 sm:px-8">
        <h1 className="title text-[clamp(2.2rem,5vw,3.2rem)] text-ink">Help &amp; FAQs</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-soft">
          Open your event link, take three quick selfies, and HeyMe compares them against the faces in
          that event’s photos. Only the event you opened is searched.
        </p>

        <div className="mt-8 space-y-3">
          {FAQS.map(([q, a]) => (
            <section key={q} className="card p-6">
              <h2 className="title-sm text-lg text-ink">{q}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{a}</p>
            </section>
          ))}
        </div>

        <div className="mt-8 rounded-2xl bg-accent-soft p-6">
          <h2 className="title-sm text-lg text-accent">Contact</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
            Photos missing, an event that should be here isn’t, or something looks broken? Reach out
            through{' '}
            <a href={brand.website} target="_blank" rel="noreferrer" className="font-bold text-accent underline">{brand.parent}</a>.
          </p>
        </div>

        <p className="mt-6">
          <a href="/privacy" className="text-sm font-semibold text-ink-soft hover:text-ink">Read our privacy promise →</a>
        </p>
      </main>
      <Footer />
    </div>
  );
}
