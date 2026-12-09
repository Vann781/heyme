import app from './app.js';
import { config } from './config.js';
import { sweepTempDir } from './services/googleDrive.js';

// An interrupted indexing run can leave half-downloaded temp files behind. On an
// ephemeral host they vanish with the box, but a restart-in-place would keep
// accumulating them, so sweep anything stale at startup.
const sweptTempFiles = sweepTempDir();
if (sweptTempFiles > 0) {
  console.warn(`Swept ${sweptTempFiles} abandoned temp file(s).`);
}

app.listen(config.port, () => {
  console.log(`HeyMe API listening on http://localhost:${config.port}`);
  console.log(`Health check: http://localhost:${config.port}/api/health`);

  if (!config.supabase.url || !config.supabase.serviceRoleKey) {
    console.warn('Warning: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — the data layer will not work.');
  }
  if (!config.googleDrive.serviceAccountJson && !config.googleDrive.serviceAccountKeyFile) {
    console.warn('Note: no Google Drive service account configured — photo indexing/delivery will be unavailable.');
  }
});
