import { useState } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { Button, Logo, Icon, Footer, Squiggle, Spark, Blob } from '../components/ui.jsx';

export function LoginPage() {
  const { signInWithGoogle } = useAuth();
  const [error, setError] = useState(null);

  async function signIn() {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <Blob className="-left-24 -top-10 h-80 w-80" color="var(--color-grape-soft)" />
      <Blob className="-right-24 bottom-0 h-96 w-96" color="#f1e9ff" />

      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo className="h-11" />
        <a href="/" className="text-sm font-semibold text-ink-soft hover:text-ink">← Home</a>
      </header>

      <main className="relative z-10 mx-auto flex max-w-5xl flex-col items-center px-5 pb-24 pt-10 text-center sm:px-8">
        <span className="pill px-4 py-2 text-sm">For organizers</span>
        <h1 className="title mt-6 text-[clamp(2.4rem,6vw,4rem)] text-ink">
          Create an event.<br />
          Share the <span className="relative inline-block"><span className="marker text-accent">link</span>
            <Squiggle className="absolute -bottom-2 left-0 h-3 w-16" /></span>. Done.
        </h1>
        <p className="mt-5 max-w-md text-[17px] leading-relaxed text-ink-soft">
          Connect your Google Drive event folder, process the photos, and give everyone a link to find
          themselves — in seconds.
        </p>

        <div className="relative mt-9">
          <Button type="button" onClick={signIn} className="px-8 py-4 text-lg">
            <GoogleMark /> Continue with Google
          </Button>
          <Spark className="absolute -right-7 -top-3 h-6 w-6" />
        </div>
        {error && <p className="mt-4 text-sm font-semibold text-[#c0362c]">{error}</p>}

        <div className="mt-12 grid max-w-3xl gap-4 sm:grid-cols-3">
          {[
            ['bolt', 'Set up in seconds', 'Name it, connect Drive, publish.'],
            ['link', 'One link to share', 'Plus a QR code for posters & stories.'],
            ['lock', 'Private by design', 'Photos stay in your Drive. Faces expire.'],
          ].map(([icon, h, p]) => (
            <div key={h} className="card p-5 text-left">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name={icon} /></div>
              <h3 className="title-sm mt-3 text-lg text-ink">{h}</h3>
              <p className="mt-1 text-sm text-ink-soft">{p}</p>
            </div>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}

function GoogleMark() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#fff" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" opacity=".0" />
      <path fill="#EA4335" d="M12 5.04c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.76 14.97.75 12 .75 7.7.75 3.99 3.22 2.18 6.81l3.66 2.84C6.71 6.96 9.14 5.04 12 5.04Z" />
      <path fill="#4285F4" d="M23.25 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.3a5.4 5.4 0 0 1-2.34 3.54v2.94h3.78c2.21-2.04 3.51-5.05 3.51-8.51Z" />
      <path fill="#FBBC05" d="M5.84 14.35a6.96 6.96 0 0 1 0-4.46L2.18 7.05a11.25 11.25 0 0 0 0 10.14l3.66-2.84Z" />
      <path fill="#34A853" d="M12 23.25c3.17 0 5.83-1.05 7.78-2.85l-3.78-2.94c-1.05.7-2.4 1.12-4 1.12-2.86 0-5.29-1.92-6.16-4.51L2.18 17.2C3.99 20.78 7.7 23.25 12 23.25Z" />
    </svg>
  );
}
