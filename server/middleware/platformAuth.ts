import { NextFunction, Request, Response } from 'express';
import { adminAuth, adminDb } from '../lib/firebaseAdmin';
import { verifySupabaseAccessToken } from '../lib/supabaseAdmin';
import type { SupabaseAppRole } from '../../src/types/supabase';

export interface PlatformAuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  role: SupabaseAppRole; // normalized: 'student' | 'teacher' | 'admin'
  rawRole: string;
  authProvider: 'firebase' | 'supabase';
  supabaseUserId: string | null;
}

export interface PlatformAuthenticatedRequest extends Request {
  platformUser?: PlatformAuthenticatedUser;
}

function normalizeRole(rawRole: string): SupabaseAppRole {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'admin' || r === 'super_admin') return 'admin';
  if (r === 'teacher' || r === 'editor') return 'teacher';
  return 'student';
}

/**
 * Dual-Auth middleware supporting BOTH active Firebase Auth sessions
 * and Supabase Auth sessions, resolving authoritative roles strictly on the server.
 */
export async function authenticatePlatformUser(
  req: PlatformAuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'يرجى تسجيل الدخول لإتمام هذه العملية.' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'رمز المصادقة مفقود.' });
  }

  // 1. Try Firebase Auth ID Token (primary platform authentication)
  if (adminAuth && adminDb) {
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const roleDoc = await adminDb.collection('userRoles').doc(decoded.uid).get();
      let rawRole = roleDoc.exists ? String(roleDoc.data()?.role || '') : '';

      if (!rawRole) {
        const emailLower = String(decoded.email || '').toLowerCase();
        if (emailLower === 'mohsenhasan96@gmail.com' && decoded.email_verified === true) {
          rawRole = 'super_admin';
        }
      }

      if (!rawRole) {
        return res.status(403).json({ error: 'لا توجد صلاحية معتمدة لهذا الحساب.' });
      }

      const profileDoc = await adminDb.collection('users').doc(decoded.uid).get().catch(() => null);
      const displayName =
        String(profileDoc?.data()?.fullName || decoded.name || decoded.email || 'مستخدم');

      req.platformUser = {
        uid: decoded.uid,
        email: String(decoded.email || ''),
        displayName,
        role: normalizeRole(rawRole),
        rawRole,
        authProvider: 'firebase',
        supabaseUserId: null,
      };
      return next();
    } catch {
      // Fall through to Supabase token verification
    }
  }

  // 2. Try Supabase JWT verification
  try {
    const verified = await verifySupabaseAccessToken(token);
    if (verified) {
      const meta = (verified.user.user_metadata || {}) as Record<string, any>;
      req.platformUser = {
        uid: verified.user.id,
        email: String(verified.user.email || ''),
        displayName: String(meta.full_name || verified.user.email || 'مستخدم'),
        role: verified.role,
        rawRole: verified.role,
        authProvider: 'supabase',
        supabaseUserId: verified.user.id,
      };
      return next();
    }
  } catch (err) {
    console.warn('[PlatformAuth] Supabase verification failed:', err);
  }

  return res.status(401).json({ error: 'جلسة الدخول غير صالحة أو منتهية الصلاحية.' });
}

export function requirePlatformRoles(allowedRoles: SupabaseAppRole[]) {
  return (req: PlatformAuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.platformUser) {
      return res.status(401).json({ error: 'غير مصرح بدون تسجيل دخول.' });
    }
    if (!allowedRoles.includes(req.platformUser.role)) {
      return res.status(403).json({
        error: 'غير مصرح لك تنفيذ هذا الإجراء بصلاحيتك الحالية (يتطلب صلاحية مدرس أو إدارة).',
      });
    }
    next();
  };
}
