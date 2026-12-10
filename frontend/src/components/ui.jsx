import { useState } from 'react';
import { Link } from 'react-router-dom';
import { brand } from '../brand.js';

/* ------------------------------------------------------------------ buttons */
export function Button({ as = 'button', variant = 'primary', className = '', children, ...props }) {
  const cls = `btn ${variant === 'primary' ? 'btn-primary' : 'btn-ghost'} inline-flex items-center justify-center gap-2 px-6 py-3 text-[15px] ${className}`;
  if (as === 'link') return <Link className={cls} {...props}>{children}</Link>;
  if (as === 'a') return <a className={cls} {...props}>{children}</a>;
  return <button className={cls} {...props}>{children}</button>;
}

export function Pill({ children, className = '' }) {
  return <span className={`pill inline-flex items-center gap-1.5 px-4 py-2 text-sm ${className}`}>{children}</span>;
}

/* ------------------------------------------------------------------ status */
const BADGE = {
  ready: 'bg-[color:var(--color-lime)] text-ink',
  published: 'bg-[color:var(--color-lime)] text-ink',
  processing: 'bg-grape-soft text-[color:var(--color-grape)]',
  indexing: 'bg-grape-soft text-[color:var(--color-grape)]',
  draft: 'bg-line text-ink-soft',
  source_connected: 'bg-accent-soft text-accent',
  failed: 'bg-[#ffe3e0] text-[#c0362c]',
  expired: 'bg-line text-muted',
};
export function Badge({ status, children }) {
  return (
    <span className={`title-sm inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ${BADGE[status] ?? 'bg-line text-ink-soft'}`}>
      {children}
    </span>
  );
}

export function Spinner({ className = '' }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-[2.5px] border-accent-soft border-t-accent ${className}`}
      aria-hidden="true"
    />
  );
}

export function Notice({ tone = 'info', children }) {
  const tones = {
    info: 'bg-accent-soft text-accent',
    warning: 'bg-[#ffe9e6] text-[#b23a30]',
    success: 'bg-[color:var(--color-lime)] text-ink',
  };
  return <div className={`rounded-2xl px-4 py-3 text-[15px] font-medium leading-relaxed ${tones[tone]}`}>{children}</div>;
}

/* ------------------------------------------------------------------ brand */
export function Logo({ className = 'h-11', to = '/' }) {
  return (
    <Link to={to} className="inline-flex items-center">
      <img src={brand.logo} alt={brand.nameSpaced} className={`${className} w-auto`} />
    </Link>
  );
}

/* ------------------------------------------------------------- line icons */
const ICONS = {
  camera: 'M4 8.5A2 2 0 0 1 6 6.5h1.2l1-1.6a1 1 0 0 1 .85-.5h5.9a1 1 0 0 1 .85.5l1 1.6H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM12 10a3.3 3.3 0 1 0 0 6.6A3.3 3.3 0 0 0 12 10z',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',
  bolt: 'M13 3 5 13h5l-1 8 8-10h-5z',
  heart: 'M12 20s-7-4.5-9.3-9A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 9.3 5C19 15.5 12 20 12 20z',
  download: 'M12 4v10m0 0 4-4m-4 4-4-4M5 19h14',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  link: 'M9 15 15 9M10 7l1-1a4 4 0 0 1 6 6l-1 1M14 17l-1 1a4 4 0 0 1-6-6l1-1',
  search: 'M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  image: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 16l4-4 4 4M14 14l2-2 4 4M15 9h.01',
  check: 'M5 13l4 4 10-11',
  calendar: 'M7 3v3M17 3v3M4 8h16M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  ticket: 'M4 9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2 2 2 0 0 0 0 4 2 2 0 0 1-2 2H6a2 2 0 0 1-2-2 2 2 0 0 0 0-4zM12 7v2m0 2v2m0 2v2',
};
export function Icon({ name, className = 'h-5 w-5', filled = false }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/* -------------------------------------------------- real-photo frame slot */
export function PhotoFrame({ src, alt = '', className = '', frame = true }) {
  const [failed, setFailed] = useState(false);
  const inner = src && !failed ? (
    <img src={src} alt={alt} onError={() => setFailed(true)}
      className="h-full w-full rounded-[inherit] object-cover" loading="lazy" />
  ) : (
    <div className="grid aspect-square w-full place-items-center rounded-[inherit] bg-grape-soft text-grape">
      <Icon name="image" className="h-8 w-8 opacity-50" />
    </div>
  );
  return frame ? <div className={`polaroid ${className}`}><div className="overflow-hidden rounded bg-grape-soft">{inner}</div></div>
    : <div className={`overflow-hidden ${className}`}>{inner}</div>;
}

/* ------------------------------------------------------------------ footer */
export function Footer() {
  return (
    <footer className="relative z-10 border-t border-line">
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-ink-soft">
          <a href="/for/college-fests" className="hover:text-ink">For college fests</a>
          <a href="/compare/fotoowl-kwikpic-alternatives" className="hover:text-ink">FotoOwl &amp; Kwikpic alternatives</a>
          <a href="/guides/google-drive-event-photo-sharing" className="hover:text-ink">Google Drive sharing guide</a>
          <a href="/open-source" className="hover:text-ink">Open source</a>
          <a href="/help" className="hover:text-ink">Help &amp; contact</a>
          <a href="/privacy" className="hover:text-ink">Privacy</a>
        </nav>
        <div className="mt-6 flex flex-col items-center justify-between gap-4 border-t border-line pt-6 sm:flex-row">
          <a href={brand.website} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-muted hover:text-ink">
            <span>A product by</span>
            <img src={brand.parentLogo} alt={brand.parent} className="h-5 w-auto" />
          </a>
          <a href={brand.repo} target="_blank" rel="noreferrer" className="text-sm font-semibold text-muted hover:text-ink">
            MIT-licensed source code · View on GitHub
          </a>
        </div>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------- doodles (SVG) */
export function Squiggle({ className = '', color = 'var(--color-lime)' }) {
  return (
    <svg className={className} viewBox="0 0 120 20" fill="none" aria-hidden="true">
      <path d="M2 14 C 20 2, 30 2, 45 11 S 80 20, 118 6" stroke={color} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
export function CurvyArrow({ className = '', color = 'var(--color-ink)' }) {
  return (
    <svg className={className} viewBox="0 0 80 70" fill="none" aria-hidden="true">
      <path d="M8 6 C 50 4, 72 20, 60 54" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M48 44 L61 57 L72 42" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function Sparkle({ className = '', color = 'var(--color-accent)' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 C 13 8, 16 11, 22 12 C 16 13, 13 16, 12 22 C 11 16, 8 13, 2 12 C 8 11, 11 8, 12 2Z" fill={color} />
    </svg>
  );
}
export function Spark({ className = '', color = 'var(--color-accent)' }) {
  // little three-line "pop" marks
  return (
    <svg className={className} viewBox="0 0 30 30" fill="none" aria-hidden="true" stroke={color} strokeWidth="3" strokeLinecap="round">
      <path d="M15 3 V 10 M4 8 L9 13 M26 8 L21 13" />
    </svg>
  );
}
export function Blob({ className = '', color = 'var(--color-grape)' }) {
  return <span className={`blob ${className}`} style={{ backgroundColor: color }} aria-hidden="true" />;
}
