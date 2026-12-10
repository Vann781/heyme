import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import healthRoutes from './routes/health.js';
import authRoutes from './routes/auth.js';
import participantRoutes from './routes/participant.js';
import photoRoutes from './routes/photos.js';
import adminRoutes from './routes/admin.js';
import platformRoutes from './routes/platform.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { attachUser, requireAuth, requireAdmin } from './middleware/auth.js';
import { securityHeaders } from './middleware/securityHeaders.js';

/**
 * `services` lets tests substitute Google Drive. In normal use the routes fall
 * back to the real service.
 */
export function createApp(services = {}) {
  const app = express();

  app.disable('x-powered-by');
  // Behind Render's load balancer: lets the app see the real protocol and
  // client IP rather than the proxy's.
  if (config.nodeEnv === 'production') app.set('trust proxy', 1);
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(securityHeaders);
  // Browser-side indexing submits batches of 512-d face embeddings as JSON,
  // which runs well past body-parser's 100 KB default (a batch of photos with
  // many faces is a few hundred KB). Raise the ceiling enough for those batches
  // while still bounding memory on the 512 MB host. Selfie/preview uploads use
  // multipart and are capped separately by multer.
  app.use(express.json({ limit: '5mb' }));

  if (services.drive) app.locals.driveService = services.drive;

  // Every route can see who is signed in; only some insist on it.
  app.use(attachUser);

  app.use('/api/health', healthRoutes);
  // Bare path for uptime monitors that prefer a root URL (UptimeRobot etc.).
  app.use('/healthz', healthRoutes);
  app.use('/api/auth', authRoutes);

  // Participants are anonymous: the event share link (/api/e/:token) grants the
  // search, and the result-session token alone authorizes photo delivery.
  app.use('/api/e', participantRoutes);
  app.use('/api/searches', photoRoutes);

  // Organizers: any signed-in user manages their own organization's events;
  // per-event authorization is enforced inside the routes.
  app.use('/api/admin', requireAuth, adminRoutes);

  // Platform super-admin only (requireAdmin = is_platform_admin / ADMIN_EMAILS).
  app.use('/api/platform', requireAdmin, platformRoutes);

  // In production the built frontend is served from here too, so the browser
  // sees one origin and the session cookie is never treated as third-party.
  if (config.serveFrontend && fs.existsSync(config.frontendDist)) {
    app.use(express.static(config.frontendDist, { maxAge: '1h', index: false }));

    // Anything that is not an API call is a client-side route.
    app.get(/^(?!\/api\/).*/, (req, res) => {
      res.sendFile(path.join(config.frontendDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp();
