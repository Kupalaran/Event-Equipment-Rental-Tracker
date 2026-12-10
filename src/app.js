import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config, ROOT_DIR } from './config.js';
import apiRoutes from './routes/index.js';
import { requestLogger } from './middleware/logger.js';
import { attachUser } from './middleware/auth.js';
import { apiNotFound, errorHandler } from './middleware/errorHandler.js';
import './services/email.js'; // registers the email listeners on the event bus

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');

/**
 * Builds the Express app. Request-response cycle:
 *   helmet -> cors -> express.json -> requestLogger -> attachUser -> /api routes -> errorHandler
 * Tests call createApp() and listen on a random port.
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render/Railway sit behind a proxy (needed for secure cookies)

  // Third-party middleware
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:'],
          'connect-src': ["'self'"],
        },
      },
    }),
  );
  app.use(cors({ origin: config.appUrl, credentials: true }));

  // Built-in middleware
  app.use(express.json({ limit: '100kb' }));

  // Custom middleware
  app.use(requestLogger);
  app.use(attachUser);

  app.use('/api', apiRoutes);
  app.use('/api', apiNotFound);

  // Pages
  // One architecture page, kept in docs/ and served here too
  app.get(['/architecture', '/architecture.html'], (req, res) => res.sendFile(path.join(DOCS_DIR, 'architecture.html')));
  app.get('/compare', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'compare.html')));
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

  // Error-handling middleware goes last
  app.use(errorHandler);
  return app;
}
