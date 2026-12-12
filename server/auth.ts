import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Router, type NextFunction, type Request, type Response } from 'express';

const SESSION_COOKIE_NAME = 'dps_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const MAX_PASSWORD_BYTES = 1024;
const MAX_TRACKED_LOGIN_IPS = 10_000;
const MAX_ACTIVE_SESSIONS = 50_000;
const scryptAsync = promisify(crypto.scrypt);

interface AuthSession {
  expiresAt: number;
  csrfToken: string;
}

interface LoginAttemptState {
  timestamps: number[];
}

export interface AuthControllerOptions {
  accessPassword: string;
  isProduction: boolean;
  now?: () => number;
}

export interface AuthController {
  router: Router;
  requireSession: (req: Request, res: Response, next: NextFunction) => void;
}

function getCookieValue(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie ?? '';
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function isSameOriginRequest(req: Request): boolean {
  const origin = req.get('origin');
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.get('host') &&
      parsed.protocol === (req.secure ? 'https:' : 'http:');
  } catch {
    return false;
  }
}

function buildCookie(value: string, isProduction: boolean, maxAgeSeconds: number): string {
  const secure = isProduction ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

export function createAuthController(options: AuthControllerOptions): AuthController {
  const router = Router();
  const sessions = new Map<string, AuthSession>();
  const loginAttempts = new Map<string, LoginAttemptState>();
  const now = options.now ?? Date.now;
  const passwordSalt = crypto.randomBytes(16);
  // Derive the configured secret once at startup; login derivation is asynchronous.
  const expectedPasswordHash = crypto.scryptSync(
    options.accessPassword,
    passwordSalt,
    64,
  );

  const getSession = (req: Request): { id: string; session: AuthSession } | null => {
    const id = getCookieValue(req, SESSION_COOKIE_NAME);
    if (!id) return null;
    const session = sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= now()) {
      sessions.delete(id);
      return null;
    }
    return { id, session };
  };

  const requireSession = (req: Request, res: Response, next: NextFunction) => {
    const current = getSession(req);
    if (!current) {
      res.status(401).json({ error: 'Autenticación requerida.', code: 'AUTH_REQUIRED' });
      return;
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (!isSameOriginRequest(req)) {
        res.status(403).json({ error: 'Origen no permitido.', code: 'CSRF_ORIGIN_REJECTED' });
        return;
      }
      const csrfHeader = req.get('x-csrf-token') ?? '';
      const supplied = Buffer.from(csrfHeader);
      const expected = Buffer.from(current.session.csrfToken);
      if (
        supplied.length !== expected.length ||
        !crypto.timingSafeEqual(supplied, expected)
      ) {
        res.status(403).json({ error: 'Token de seguridad inválido.', code: 'CSRF_TOKEN_INVALID' });
        return;
      }
    }

    next();
  };

  router.get('/session', (req, res) => {
    const current = getSession(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authenticated: Boolean(current),
      csrfToken: current?.session.csrfToken ?? null,
    });
  });

  router.post('/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: 'Origen no permitido.', code: 'CSRF_ORIGIN_REJECTED' });
      return;
    }

    const currentTime = now();
    const ip = req.ip || 'unknown';
    const cutoff = currentTime - LOGIN_WINDOW_MS;

    // Bound memory use and remove stale entries opportunistically.
    for (const [trackedIp, trackedState] of loginAttempts) {
      trackedState.timestamps = trackedState.timestamps.filter((timestamp) => timestamp > cutoff);
      if (trackedState.timestamps.length === 0) loginAttempts.delete(trackedIp);
    }
    for (const [sessionId, session] of sessions) {
      if (session.expiresAt <= currentTime) sessions.delete(sessionId);
    }

    if (!loginAttempts.has(ip) && loginAttempts.size >= MAX_TRACKED_LOGIN_IPS) {
      res.status(429).json({ error: 'Servicio de acceso temporalmente ocupado. Inténtalo más tarde.', code: 'LOGIN_CAPACITY_EXCEEDED' });
      return;
    }

    const state = loginAttempts.get(ip) ?? { timestamps: [] };
    state.timestamps = state.timestamps.filter((timestamp) => timestamp > cutoff);
    if (state.timestamps.length >= LOGIN_MAX_ATTEMPTS) {
      res.setHeader('Retry-After', String(Math.ceil((state.timestamps[0] + LOGIN_WINDOW_MS - now()) / 1000)));
      res.status(429).json({ error: 'Demasiados intentos. Inténtalo más tarde.', code: 'LOGIN_RATE_LIMITED' });
      return;
    }

    const suppliedPassword =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (!suppliedPassword || Buffer.byteLength(suppliedPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      res.status(400).json({ error: 'La contraseña no es válida.', code: 'INVALID_PASSWORD_INPUT' });
      return;
    }

    // Reserve the attempt before expensive hashing so concurrent requests cannot bypass the limit.
    state.timestamps.push(currentTime);
    loginAttempts.set(ip, state);

    let suppliedHash: Buffer;
    try {
      suppliedHash = await scryptAsync(suppliedPassword, passwordSalt, 64) as Buffer;
    } catch {
      res.status(503).json({ error: 'No se pudo verificar el acceso temporalmente.', code: 'AUTH_CRYPTO_UNAVAILABLE' });
      return;
    }
    const passwordMatches = crypto.timingSafeEqual(suppliedHash, expectedPasswordHash);
    if (!passwordMatches) {
      res.status(401).json({ error: 'Contraseña incorrecta.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    loginAttempts.delete(ip);
    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      res.status(503).json({ error: 'No se pueden crear más sesiones temporalmente.', code: 'SESSION_CAPACITY_EXCEEDED' });
      return;
    }
    const sessionId = crypto.randomBytes(32).toString('base64url');
    const csrfToken = crypto.randomBytes(32).toString('base64url');
    sessions.set(sessionId, { expiresAt: now() + SESSION_TTL_MS, csrfToken });
    res.setHeader('Set-Cookie', buildCookie(sessionId, options.isProduction, SESSION_TTL_MS / 1000));
    res.json({ authenticated: true, csrfToken });
  });

  router.post('/logout', requireSession, (req, res) => {
    const current = getSession(req);
    if (current) sessions.delete(current.id);
    res.setHeader('Set-Cookie', buildCookie('', options.isProduction, 0));
    res.status(204).end();
  });

  return { router, requireSession };
}
