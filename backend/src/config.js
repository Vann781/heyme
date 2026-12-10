import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

/** Resolve a possibly-relative path from the .env against the backend folder. */
function resolveFromBackend(value) {
  if (!value) return null;
  return path.isAbsolute(value) ? value : path.join(backendRoot, value);
}

export const config = Object.freeze({
  backendRoot,
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  /** Where participants land after signing in. */
  frontendUrl: process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'http://localhost:5173',

  // Legacy SQLite store — still the live data layer until the Postgres port is
  // wired into the routes. Reads SQLITE_DB_FILE so DATABASE_URL can become the
  // Postgres connection string (convention + matches the Render blueprint).
  databaseFile: resolveFromBackend(process.env.SQLITE_DB_FILE || './data/photo_finder.db'),

  // Supabase Postgres. The new multi-tenant data layer connects with the
  // service-role key / pooled connection string; RLS is defence-in-depth.
  databaseUrl: process.env.DATABASE_URL || '',
  supabase: {
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  },

  tempDir: path.join(backendRoot, 'temp'),
  /** Where the ONNX model files live. Point at a mounted disk in production. */
  modelsDir: resolveFromBackend(process.env.MODELS_DIR || './models'),

  googleDrive: {
    rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '',
    serviceAccountKeyFile: resolveFromBackend(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE),
    // Hosts rarely let you upload a file, so the same JSON can be supplied
    // as an environment variable instead. Takes precedence over the file.
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
  },

  /**
   * Whether this process also serves the built frontend. Defaults on in
   * production, where one service hosting both keeps the login cookie
   * first-party. Set SERVE_FRONTEND=false when the frontend is deployed
   * separately.
   */
  serveFrontend:
    process.env.SERVE_FRONTEND !== undefined
      ? process.env.SERVE_FRONTEND === 'true'
      : process.env.NODE_ENV === 'production',
  frontendDist: path.resolve(backendRoot, '..', 'frontend', 'dist'),

  /**
   * SameSite policy for the login cookie.
   *
   * "lax" is right whenever the browser sees one origin — either one service
   * serving both, or a frontend that proxies /api to the backend.
   *
   * "none" is required if the frontend really is on another site, and forces
   * Secure. Be aware that Safari and iOS block third-party cookies outright,
   * so sign-in will fail there. Prefer a proxy or a shared parent domain.
   */
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',

  /**
   * Cookie Domain. Set to ".itadaki17.tech" in production so the auth cookie is
   * sent to both photos. (frontend) and photos-api. (backend) — they are
   * different origins but the same site. Left empty in development, where the
   * cookie stays host-only (localhost).
   */
  cookieDomain: process.env.COOKIE_DOMAIN || '',

  // Phase 7 — participant Google login. Placeholders for now.
  googleOAuth: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
  },

  adminEmails: (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),

  /** Which face model set to load: "large" (most accurate) or "small". */
  faceModel: process.env.FACE_MODEL || 'large',

  /**
   * CPU threads per ONNX inference. Render's free tier has very little CPU, so
   * the default is kept deliberately low — lower than the old min(8, cpus-1).
   * A dedicated indexing box can raise it with FACE_THREADS.
   */
  faceThreads:
    Number(process.env.FACE_THREADS) || Math.min(2, Math.max(1, os.cpus().length - 1)),

  /** Image-decoding limits — the main lever on peak RAM. */
  image: {
    /** Longest edge a photo is worked at before detection. */
    maxWorkingSize: Number(process.env.IMAGE_MAX_WORKING_SIZE) || 1600,
    /**
     * Decoded-pixel ceiling, a decompression-bomb guard. An image larger than
     * this is skipped before sharp materializes it. 60 MP clears any real
     * camera while stopping a crafted header from exhausting a 512 MB host.
     */
    maxPixels: Number(process.env.IMAGE_MAX_PIXELS) || 60_000_000,
    /**
     * Largest HEIC the delivery path will convert on the web service. libheif
     * holds the whole decoded bitmap, so an oversized HEIC is refused rather
     * than risk the 512 MB backend. Indexing is bounded by maxFileBytes below.
     */
    maxHeicBytes: Number(process.env.MAX_HEIC_BYTES) || 24 * 1024 * 1024,
  },

  /** Indexing memory + safety knobs. */
  indexing: {
    /**
     * Photos processed at a time. One keeps peak RAM to a single image; the
     * in-process indexer is sequential by design and does not raise this.
     */
    concurrency: Number(process.env.INDEXING_CONCURRENCY) || 1,
    /**
     * Downloads kept in flight. 1 serializes download and processing so only
     * one photo is ever resident — the memory-conservative default. Raising it
     * trades RAM for throughput on a roomy box. Clamped to at least 1.
     */
    prefetch: Number(process.env.INDEXING_PREFETCH ?? 1),
    /**
     * Above this size a download streams to a temp file instead of buffering,
     * so the compressed bytes never sit in the JS heap.
     */
    streamToTempThresholdBytes:
      Number(process.env.INDEXING_STREAM_TO_TEMP_BYTES) || 8 * 1024 * 1024,
    /** Hard per-file ceiling. A larger file is skipped with a clear error. */
    maxFileBytes: Number(process.env.INDEXING_MAX_FILE_BYTES) || 40 * 1024 * 1024,
  },

  // Cosine similarity between ArcFace embeddings, 0 to 1.
  // Calibrated on real event photos — see npm run calibrate.
  faceMatchThreshold: Number(process.env.FACE_MATCH_THRESHOLD) || 0.4,

  sessionSecret: process.env.SESSION_SECRET || '',

  /** How long a set of search results stays reachable. */
  searchSessionTtlMinutes: Number(process.env.SEARCH_SESSION_TTL_MINUTES) || 120,

  /**
   * Lightweight gallery previews. Instead of streaming a full Drive original for
   * every thumbnail, we serve a small WebP — generated in the organizer's browser
   * at index time and stored in a private Supabase bucket, or produced on demand
   * for older events. Keeps the 0.1-CPU free service off the hot path.
   */
  preview: {
    bucket: process.env.PREVIEW_BUCKET || 'heyme-previews',
    maxEdge: Number(process.env.PREVIEW_MAX_EDGE) || 480,
    quality: Number(process.env.PREVIEW_QUALITY) || 72, // webp quality 1..100
  },

  /** Performance instrumentation — structured stage-timing logs, on by default. */
  perf: { log: process.env.PERF_LOG !== 'false' },
});
