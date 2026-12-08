import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import env, { allowedOrigins } from './config/env.js';
import logger from './config/logger.js';
import v1Routes from './routes/v1/index.js';
import adminRoutes from './routes/adminRoutes.js';
import publicReleasesRoutes from './routes/publicReleasesRoutes.js';
import { noSqlSanitize } from './middlewares/sanitize.js';
import { globalLimiter } from './middlewares/rateLimit.js';
import { errorHandler, apiNotFound } from './middlewares/error.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", ...allowedOrigins],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: env.NODE_ENV === 'production' ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    })
  );

  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(noSqlSanitize);

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
      })
    );
  }

  app.use('/api', globalLimiter);

  app.use(env.ADMIN_API_PREFIX, adminRoutes);
  app.use('/api/v1', v1Routes);
  app.use('/api/releases', publicReleasesRoutes);

  app.use('/api', apiNotFound);
  app.use('/api/*', apiNotFound);

  app.use(['/admin', '/admin/login'], apiNotFound);

  if (fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        index: false,
        maxAge: '1y',
        setHeaders(res, filePath) {
          if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else if (env.NODE_ENV === 'production') {
    logger.warn({ clientDist }, 'Client build not found. Run npm run build before npm start.');
  }

  app.use(errorHandler);

  return app;
}

export default createApp;
