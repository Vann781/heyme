/**
 * Static prerender for the marketing/SEO pages.
 *
 * Runs after `vite build`. For each entry in src/marketing/pages.mjs it writes a
 * fully-formed, crawlable dist/<path>/index.html — real headline, copy, metadata
 * and links in the initial HTML — reusing the hashed Tailwind CSS that Vite just
 * emitted. These pages intentionally do NOT load the app bundle, so they stay
 * lightweight and never hit the SPA catch-all redirect. Also emits sitemap.xml.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PAGES, ORIGIN } from '../src/marketing/pages.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const today = new Date().toISOString().slice(0, 10);

if (!existsSync(join(dist, 'index.html'))) {
  console.error('prerender: dist/index.html not found — run `vite build` first.');
  process.exit(1);
}

// Reuse the exact hashed stylesheet(s) Vite emitted for the app.
const builtIndex = readFileSync(join(dist, 'index.html'), 'utf8');
const cssLinks = [...builtIndex.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/g)].map((m) => m[1]);
const cssHref = cssLinks.find((h) => h.startsWith('/assets/')) || cssLinks[0];
if (!cssHref) {
  console.error('prerender: could not find a built CSS asset in dist/index.html.');
  process.exit(1);
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const OG_IMAGE = `${ORIGIN}/brand/og.jpg`;

function document({ path, title, description, ogTitle, ogDescription, bodyHtml }) {
  const url = `${ORIGIN}${path}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#f6f2ea" />
    <link rel="icon" type="image/png" href="/brand/heyme-icon.png" />
    <link rel="apple-touch-icon" href="/brand/heyme-icon.png" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${esc(url)}" />
    <meta property="og:title" content="${esc(ogTitle || title)}" />
    <meta property="og:description" content="${esc(ogDescription || description)}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:image" content="${OG_IMAGE}" />
    <meta property="og:site_name" content="Hey Me" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(ogTitle || title)}" />
    <meta name="twitter:description" content="${esc(ogDescription || description)}" />
    <meta name="twitter:image" content="${OG_IMAGE}" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
      rel="stylesheet"
    />
    <link rel="stylesheet" href="${cssHref}" />
    <style>html,body{background-color:#f6f2ea}</style>
  </head>
  <body>${bodyHtml}
  </body>
</html>
`;
}

let count = 0;
for (const pageDef of PAGES) {
  const outDir = join(dist, pageDef.path.replace(/^\//, ''));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.html'), document(pageDef), 'utf8');
  console.log('prerender:', pageDef.path, '->', `dist${pageDef.path}/index.html`);
  count += 1;
}

// Sitemap: canonical, indexable public URLs only (homepage + marketing pages).
const urls = ['/', ...PAGES.map((p) => p.path)];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((u) => `  <url><loc>${ORIGIN}${u === '/' ? '/' : u}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>${u === '/' ? '1.0' : '0.8'}</priority></url>`)
  .join('\n')}
</urlset>
`;
writeFileSync(join(dist, 'sitemap.xml'), sitemap, 'utf8');
console.log(`prerender: wrote sitemap.xml (${urls.length} urls)`);
console.log(`prerender: done (${count} marketing pages)`);
