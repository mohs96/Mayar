import { Request, Response, NextFunction } from 'express';
import { adminDb } from '../lib/firebaseAdmin';

/**
 * Extracts normalized client IP respecting reverse proxies.
 */
export function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(xff) && xff.length > 0 && xff[0]) {
    return String(xff[0]).split(',')[0].trim().slice(0, 64);
  }
  return String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Non-blocking security audit logger storing high-signal events in Firestore
 * `securityAuditLogs` (Admin SDK write-only, readable only by admins).
 */
export async function recordSecurityEvent(event: {
  type:
    | 'RATE_LIMIT_TRIGGERED'
    | 'BRUTE_FORCE_CODE_CHECK'
    | 'UNAUTHORIZED_ACCESS'
    | 'PAYLOAD_SANITIZED'
    | 'INVALID_INPUT_BLOCKED';
  path: string;
  method: string;
  ip: string;
  uid?: string;
  detail?: string;
}): Promise<void> {
  const safeDetail = String(event.detail || '').slice(0, 240);
  console.warn(
    `[SECURITY:${event.type}] ${event.method} ${event.path} ip=${event.ip}${event.uid ? ` uid=${event.uid}` : ''} ${safeDetail}`
  );
  if (!adminDb) return;
  try {
    await adminDb.collection('securityAuditLogs').add({
      ...event,
      detail: safeDetail,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal: logging must never crash or degrade API availability
  }
}

/**
 * Global HTTP security headers middleware.
 * Intentionally omits X-Frame-Options / frame-ancestors so embedded preview iframes render normally.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()'
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.originalUrl.startsWith('/api') || req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }

  next();
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(
  value: unknown,
  depth: number,
  removedKeys: string[]
): unknown {
  if (depth > 20) {
    throw new Error('PAYLOAD_DEPTH_EXCEEDED');
  }
  if (value === null || value === undefined || Buffer.isBuffer(value)) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, removedKeys));
  }
  if (typeof value === 'object') {
    const src = value as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(src)) {
      if (FORBIDDEN_KEYS.has(key) || key.startsWith('$')) {
        removedKeys.push(key);
        continue;
      }
      clean[key] = sanitizeValue(src[key], depth + 1, removedKeys);
    }
    return clean;
  }
  return value;
}

/**
 * Strips prototype-pollution keys and query-operator injection keys (`$...`)
 * from incoming JSON bodies and query parameters, and caps object nesting depth.
 */
export function sanitizeIncomingPayloads(req: Request, res: Response, next: NextFunction) {
  const removedKeys: string[] = [];
  try {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      req.body = sanitizeValue(req.body, 0, removedKeys);
    }
    if (req.query && typeof req.query === 'object') {
      const sanitizedQuery = sanitizeValue(req.query, 0, removedKeys) as Record<string, any>;
      for (const k of Object.keys(req.query)) {
        if (FORBIDDEN_KEYS.has(k) || k.startsWith('$')) {
          delete (req.query as Record<string, any>)[k];
        } else if (Object.prototype.hasOwnProperty.call(sanitizedQuery, k)) {
          (req.query as Record<string, any>)[k] = sanitizedQuery[k];
        }
      }
    }

    if (removedKeys.length > 0) {
      void recordSecurityEvent({
        type: 'PAYLOAD_SANITIZED',
        path: req.originalUrl || req.path,
        method: req.method,
        ip: extractClientIp(req),
        detail: `Stripped keys: ${removedKeys.slice(0, 6).join(', ')}`,
      });
    }
    next();
  } catch (err: any) {
    if (err?.message === 'PAYLOAD_DEPTH_EXCEEDED') {
      void recordSecurityEvent({
        type: 'INVALID_INPUT_BLOCKED',
        path: req.originalUrl || req.path,
        method: req.method,
        ip: extractClientIp(req),
        detail: 'Excessive JSON nesting depth rejected',
      });
      return res.status(400).json({ error: 'بنية البيانات المرسلة غير صالحة أو عميقة جداً.' });
    }
    next(err);
  }
}

interface RateBucket {
  count: number;
  resetAt: number;
  lastLoggedViolationAt?: number;
}

export interface RateLimiterOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  message: string;
  keyGenerator?: (req: Request) => string;
  eventType?: 'RATE_LIMIT_TRIGGERED' | 'BRUTE_FORCE_CODE_CHECK';
}

/**
 * Memory-bounded sliding-window rate limiter with standard headers & security logging.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, RateBucket>();
  const MAX_BUCKETS = 10_000;

  const prune = (now: number) => {
    if (buckets.size < MAX_BUCKETS) return;
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) {
        buckets.delete(k);
      }
      if (buckets.size < MAX_BUCKETS * 0.75) break;
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') return next();

    const now = Date.now();
    prune(now);

    const ip = extractClientIp(req);
    const key = options.keyGenerator ? options.keyGenerator(req) : `${options.name}:${ip}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - 1)));
      return next();
    }

    existing.count += 1;
    const remaining = Math.max(0, options.maxRequests - existing.count);
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));

      // Throttle security event logging per bucket (at most once per window)
      if (!existing.lastLoggedViolationAt || now - existing.lastLoggedViolationAt > options.windowMs) {
        existing.lastLoggedViolationAt = now;
        void recordSecurityEvent({
          type: options.eventType || 'RATE_LIMIT_TRIGGERED',
          path: req.originalUrl || req.path,
          method: req.method,
          ip,
          uid: (req as any).user?.uid,
          detail: `${options.name}: ${existing.count}/${options.maxRequests}`,
        });
      }

      return res.status(429).json({
        error: options.message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    next();
  };
}

export const generalApiLimiter = createRateLimiter({
  name: 'api_global',
  windowMs: 60_000,
  maxRequests: 240,
  message: 'تم إرسال طلبات كثيرة جداً في وقت قصير. يرجى التمهل قليلاً والمحاولة مجدداً.',
});

export const publicCodeCheckLimiter = createRateLimiter({
  name: 'code_check',
  windowMs: 120_000,
  maxRequests: 12,
  message: 'تم رصد محاولات فحص متكررة للكود. يرجى الانتظار دقيقتين ثم المحاولة مجدداً.',
  eventType: 'BRUTE_FORCE_CODE_CHECK',
});

export const codeActivationLimiter = createRateLimiter({
  name: 'code_activate',
  windowMs: 600_000,
  maxRequests: 12,
  message: 'تم تجاوز عدد محاولات التفعيل المسموح بها مؤقتاً. يرجى المحاولة بعد عدة دقائق.',
  eventType: 'BRUTE_FORCE_CODE_CHECK',
  keyGenerator: (req) => `code_activate:${extractClientIp(req)}:${(req as any).user?.uid || 'anon'}`,
});

export const aiEndpointLimiter = createRateLimiter({
  name: 'ai_endpoints',
  windowMs: 60_000,
  maxRequests: 45,
  message: 'تم تجاوز الحد السريع لطلبات الذكاء الاصطناعي. انتظر دقيقة واحدة ثم حاول مجدداً.',
  keyGenerator: (req) => `ai:${extractClientIp(req)}:${(req as any).user?.uid || 'anon'}`,
});

/**
 * Masks phone numbers for unauthenticated previews (e.g., 07701234567 -> *******4567).
 */
export function maskPhoneNumber(rawPhone: unknown): string {
  const digits = String(rawPhone || '').trim();
  if (!digits) return '';
  if (digits.length <= 4) return '*'.repeat(digits.length);
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}
