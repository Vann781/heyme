/**
 * Local indexer — run event photo processing on YOUR machine (real CPU) instead
 * of the free server (0.1 CPU). Results go to the same Supabase, so the live
 * site serves the search normally.
 *
 *   npm run index -- --list            # list events + their ids
 *   npm run index -- "My Event"        # index by title
 *   npm run index -- <event-id>        # index by id
 *
 * Needs backend/.env with SUPABASE_* and the Google service account configured,
 * and the models downloaded (npm run models:download).
 */
import os from 'node:os';

// Use the machine's cores (set BEFORE config loads, via dynamic import below).
process.env.FACE_THREADS ||= String(Math.min(8, Math.max(1, os.cpus().length - 1)));

const { getSupabase } = await import('../src/db/supabase.js');
const { getEventIndexer } = await import('../src/services/eventIndexer.js');

const arg = process.argv.slice(2).join(' ').trim();
const db = getSupabase();

async function listEvents() {
  const { data, error } = await db
    .from('heyme_events')
    .select('id, title, status')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  if (!data.length) return console.log('No events yet. Create one in the dashboard first.');
  console.log('\n  STATUS            ID                                    EVENT');
  for (const e of data) console.log(`  ${e.status.padEnd(16)}  ${e.id}  ${e.title}`);
  console.log('\nRun:  npm run index -- <id>');
}

async function resolveEventId(input) {
  if (/^[0-9a-f-]{36}$/i.test(input)) return input;
  const { data } = await db.from('heyme_events').select('id').ilike('title', input).limit(1).maybeSingle();
  return data?.id ?? null;
}

if (!arg || arg === '--list') {
  await listEvents();
  process.exit(0);
}

const eventId = await resolveEventId(arg);
if (!eventId) {
  console.error(`No event matched "${arg}". Run:  npm run index -- --list`);
  process.exit(1);
}

const indexer = getEventIndexer();
console.log(`Indexing with ${process.env.FACE_THREADS} threads on ${os.cpus().length} cores — much faster than the free server.\n`);

const timer = setInterval(() => {
  const p = indexer.progressFor(eventId);
  if (p?.total != null) process.stdout.write(`\r  ${p.processed}/${p.total} photos · ${p.faces} faces · ${p.failed || 0} skipped    `);
}, 400);

try {
  const stats = await indexer.indexNow(eventId);
  clearInterval(timer);
  console.log(`\n\n✓ Done — ${stats.processed} photos, ${stats.faces} faces, ${stats.failed} skipped.`);
  console.log('The event is now "ready". Publish it in the dashboard to share the link.');
  process.exit(0);
} catch (e) {
  clearInterval(timer);
  console.error(`\n\nFailed: ${e.message}`);
  process.exit(1);
}
