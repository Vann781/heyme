/**
 * Smoke test: can the backend reach Supabase and see the heyme_ schema?
 *   npm run test:supabase
 * Reports reachability + a count on each core table. Writes nothing.
 */
import { getSupabase } from '../src/db/supabase.js';

const TABLES = [
  'heyme_profiles',
  'heyme_organizations',
  'heyme_events',
  'heyme_event_photos',
  'heyme_face_index',
  'heyme_search_sessions',
  'heyme_platform_settings',
];

const supabase = getSupabase();
let ok = 0;

for (const table of TABLES) {
  const { count, error } = await supabase
    .from(table)
    .select('*', { count: 'exact', head: true });

  if (error) {
    console.error(`  ✗ ${table}: ${error.message}`);
  } else {
    console.log(`  ✓ ${table}: ${count ?? 0} rows`);
    ok += 1;
  }
}

console.log(`\n${ok}/${TABLES.length} tables reachable.`);
process.exit(ok === TABLES.length ? 0 : 1);
