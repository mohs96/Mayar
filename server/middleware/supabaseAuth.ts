import { Request, Response, NextFunction } from 'express';
import type { User } from '@supabase/supabase-js';
import {
  isSupabaseServerConfigured,
  verifySupabaseAccessToken,
} from '../lib/supabaseAdmin';
import type { SupabaseAppRole } from '../../src/types/supabase';

export interface SupabaseAuthenticatedRequest extends Request {
  supabaseUser?: User;
  supabaseRole?: SupabaseAppRole;
  supabaseToken?: string;
}

/**
 * Verifies a Supabase JWT sent via `Authorization: Bearer <access_token>`
 * and resolves the authoritative role (`student`, `teacher`, `admin`) from DB.
 */
export async function authenticateSupabaseUser(
  req: SupabaseAuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const status = isSupabaseServerConfigured();
  if (!status.hasUrl || (!status.hasPublicKey && !status.hasSecretKey)) {
    return res.status(503).json({
      error: 'خدمة Supabase غير مهيأة بعد على الخادم.',
      code: 'SUPABASE_NOT_CONFIGURED',
    });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'يرجى إرسال رمز المصادقة.' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'رمز المصادقة مفقود.' });
  }

  try {
    const verified = await verifySupabaseAccessToken(token);
    if (!verified) {
      return res.status(401).json({ error: 'جلسة الدخول غير صالحة أو منتهية الصلاحية.' });
    }

    req.supabaseUser = verified.user;
    req.supabaseRole = verified.role;
    req.supabaseToken = token;
    next();
  } catch (err) {
    console.error('[SupabaseAuthMiddleware] Token verification error:', err);
    return res.status(503).json({
      error: 'تعذر التحقق من الجلسة مع خدمة المصادقة حالياً.',
    });
  }
}

/**
 * Enforces strict RBAC for `student`, `teacher`, and `admin` roles.
 */
export function requireSupabaseRoles(allowedRoles: SupabaseAppRole[]) {
  return (req: SupabaseAuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.supabaseUser || !req.supabaseRole) {
      return res.status(401).json({ error: 'غير مصرح بدون تسجيل دخول.' });
    }
    if (!allowedRoles.includes(req.supabaseRole)) {
      return res.status(403).json({
        error: 'غير مصرح لك بالوصول إلى هذا المورد بصلاحيتك الحالية.',
      });
    }
    next();
  };
}
