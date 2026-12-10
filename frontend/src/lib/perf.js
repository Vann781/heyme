/**
 * Tiny, dependency-free performance measurement for the participant flow.
 * The metric that matters is time-to-first-thumbnail: how long from tapping
 * "Find my photos" (and from opening the event link) until a real photo is
 * actually painted. No PII ever — we only pass timestamps, never tokens or URLs.
 */
export const now = () => performance.now();

let logged = false;

/**
 * Logs the two durations once, when the first thumbnail renders. Timestamps are
 * carried via router state (see EventLinkPage -> ResultsPage), so this needs no
 * shared module state. Quiet unless VITE_PERF === 'true' (then console.info);
 * otherwise it stays on console.debug so it never clutters a real user's console.
 */
export function logFirstThumbnail({ eventOpenAt, searchTapAt } = {}) {
  if (logged) return;
  logged = true;
  const t = now();
  const tap = searchTapAt != null ? Math.round(t - searchTapAt) : null;
  const open = eventOpenAt != null ? Math.round(t - eventOpenAt) : null;
  const line = `[perf] tap->firstThumbnail=${tap}ms open->firstThumbnail=${open}ms`;
  if (import.meta.env.VITE_PERF === 'true') console.info(line);
  else console.debug(line);
}
