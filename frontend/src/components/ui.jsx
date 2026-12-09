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
export function Logo({ className = 'h-8', to = '/' }) {
  return (
    <Link to={to} className="inline-flex items-center">
      <img src={brand.logo} alt={brand.nameSpaced} className={`${className} w-auto`} />
    </Link>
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
