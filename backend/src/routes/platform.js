import { Router } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import * as repo from '../db/heyme.js';

/**
 * Super-admin (platform) controls. Mounted behind requireAdmin, so only a
 * platform admin (an ADMIN_EMAILS bootstrap account or is_platform_admin) can
 * reach it. Deliberately exposes only aggregate counters + operational controls
 * — never participant photos or raw biometric data.
 */
const router = Router();

const SETTING_KEYS = ['search_enabled', 'registration_enabled', 'max_active_events'];

/** GET /api/platform/stats — aggregate, non-identifying counters. */
router.get('/stats', async (req, res) => {
  res.json(await repo.platformStats());
});

/** GET /api/platform/organizations — every organization + status. */
router.get('/organizations', async (req, res) => {
  const orgs = await repo.listAllOrganizations();
  res.json(orgs.map((o) => ({ id: o.id, name: o.name, status: o.status, createdAt: o.created_at })));
});

/** POST /api/platform/organizations/:id/suspend — suspend / reinstate. */
router.post('/organizations/:id/suspend', async (req, res) => {
  const status = req.body?.suspended ? 'suspended' : 'active';
  const org = await repo.setOrganizationStatus(req.params.id, status);
  res.json({ id: org.id, status: org.status });
});

/** GET /api/platform/settings — feature flags + limits. */
router.get('/settings', async (req, res) => {
  const out = {};
  for (const key of SETTING_KEYS) out[key] = await repo.getPlatformSetting(key);
  res.json(out);
});

/** POST /api/platform/settings — set a feature flag / limit. */
router.post('/settings', async (req, res) => {
  const { key, value } = req.body ?? {};
  if (!SETTING_KEYS.includes(key)) throw new AppError('Unknown setting.', 400);
  await repo.setPlatformSetting(key, value, req.user.id);
  res.json({ key, value });
});

export default router;
