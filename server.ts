import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { createAiDesignRouter } from './server/aiDesignRoutes.ts';
import { createAuthController } from './server/auth.ts';
import {
  getServerAiConfig,
  validateDeploymentStoragePolicy,
  type ServerAiConfig,
} from './server/config.ts';
import type { GeminiClientLike } from './server/geminiClient.ts';
import { initializeRateLimiterPersistence } from './server/rateLimiter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createBaseExpressApp(
  cfg: ServerAiConfig,
  options?: { aiClientOverride?: GeminiClientLike },
): Express {
  const app = express();

  if (!cfg.privateAccessPassword) {
    throw new Error('DPS_ACCESS_PASSWORD es obligatorio para iniciar Desktop Preview Studio.');
  }
  const auth = createAuthController({
    accessPassword: cfg.privateAccessPassword,
    isProduction: cfg.isProduction,
  });

  if (cfg.trustProxyDisabled || !cfg.trustedProxyMatcher) {
    app.set('trust proxy', false);
  } else {
    app.set('trust proxy', cfg.trustedProxyMatcher);
  }

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  app.use(
    (err: unknown, req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        const errObj = err as { type?: string } | null;
        if (errObj?.type === 'entity.too.large') {
          res.status(413).json({
            error:
              'Las imágenes o archivos adjuntos superan el límite máximo permitido por solicitud (8 MB). Reduce el tamaño o cantidad de imágenes.',
            code: 'PAYLOAD_TOO_LARGE',
          });
          return;
        }
        if (err instanceof SyntaxError) {
          res.status(400).json({
            error: 'El cuerpo JSON de la solicitud no es válido.',
            code: 'INVALID_JSON',
          });
          return;
        }
      }
      next(err);
    },
  );

  app.use('/api/auth', auth.router);
  app.use('/api/ai', auth.requireSession, createAiDesignRouter(options));

  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Ruta API no encontrada.',
      code: 'NOT_FOUND',
    });
  });

  app.use(
    '/api',
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      console.error('Error interno en API:', err);
      res.status(500).json({
        error: 'Error interno inesperado en el servidor API.',
        code: 'INTERNAL_SERVER_ERROR',
      });
    },
  );

  return app;
}

async function startServer() {
  const cfg = getServerAiConfig();
  validateDeploymentStoragePolicy(cfg);
  initializeRateLimiterPersistence();

  const app = createBaseExpressApp(cfg);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/version-b.html', (_req, res) => {
      res.sendFile(path.join(distDir, 'version-b.html'));
    });
    app.get('/alternativa.html', (_req, res) => {
      const altFile = path.join(distDir, 'alternativa.html');
      if (fs.existsSync(altFile)) {
        res.sendFile(altFile);
      } else {
        res.sendFile(path.join(distDir, 'index.html'));
      }
    });
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(cfg.port, cfg.bindHost, () => {
    console.log(
      `Desktop Preview Studio server escuchando en http://${cfg.bindHost}:${cfg.port} (modo: ${process.env.NODE_ENV ?? 'development'})`,
    );
  });
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Error fatal al iniciar el servidor Express:', err);
    process.exit(1);
  });
}
