import { Router } from 'express';

const router = Router();

/**
 * Lightweight liveness check for uptime monitors (UptimeRobot, Render health
 * checks, etc.). No DB or external calls so it stays fast and can't be taken
 * down by a slow dependency — it only reports that the process is up. Pinging
 * it every few minutes also keeps Render's free instance from sleeping.
 */
router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

export default router;
