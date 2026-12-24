import { Request, Response, NextFunction } from 'express';
import { adminAuth, adminDb, getAdminInitError } from '../lib/firebaseAdmin';
import { isSuperAdminEmail } from '../lib/superAdmin';

export interface AuthenticatedRequest extends Request {
  user?: any;
  userRole?: string;
}

/**
 * Middleware to verify Firebase Auth ID Token.
 * Authoritative: Derives identity strictly from cryptographically verified token.
 * Never trusts client-supplied headers or body parameters for UID.
 */
export async function authenticateFirebaseUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authentication token', code: 'MISSING_TOKEN' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication token', code: 'MISSING_TOKEN' });
  }

  if (!adminAuth) {
    console.error('[AuthMiddleware] Firebase Admin Auth uninitialized:', getAdminInitError());
    return res.status(503).json({
      error: 'Authentication service is temporarily unavailable',
      code: 'ADMIN_AUTH_UNCONFIGURED',
    });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error: any) {
    console.warn('[AuthMiddleware] Invalid ID token:', error?.code || error?.message);
    return res.status(401).json({
      error: 'Invalid or expired authentication token',
      code: 'INVALID_TOKEN',
    });
  }
}

/**
 * Middleware to require specific roles.
 * Reads authoritatively from Firestore using Admin SDK.
 */
export function requireRoles(allowedRoles: string[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !req.user.uid) {
      return res.status(401).json({ error: 'Unauthenticated', code: 'UNAUTHENTICATED' });
    }

    if (!adminDb) {
      return res.status(503).json({
        error: 'Database service unavailable',
        code: 'ADMIN_DB_UNCONFIGURED',
      });
    }

    try {
      const verifiedUid = req.user.uid;
      let roleDoc = await adminDb.collection('userRoles').doc(verifiedUid).get();

      // Owner-only fallback safeguard (no email-prefix privilege escalation)
      if (!roleDoc.exists) {
        const isVerifiedOwner = isSuperAdminEmail(req.user.email, req.user.email_verified);
        if (isVerifiedOwner) {
          await adminDb.collection('userRoles').doc(verifiedUid).set(
            { role: 'super_admin', email: req.user.email, updatedAt: new Date().toISOString() },
            { merge: true }
          );
          roleDoc = await adminDb.collection('userRoles').doc(verifiedUid).get();
        }
      }

      if (!roleDoc.exists) {
        return res.status(403).json({
          error: 'Forbidden: No role assigned to this account',
          code: 'ROLE_NOT_FOUND',
        });
      }

      const role = roleDoc.data()?.role;
      if (!role || !allowedRoles.includes(role)) {
        return res.status(403).json({
          error: 'Forbidden: Insufficient permissions for this resource',
          code: 'INSUFFICIENT_ROLE',
        });
      }

      req.userRole = role;
      next();
    } catch (error: any) {
      console.error('[AuthMiddleware] Failed to verify user role:', error?.code || error?.name || 'Error');
      return res.status(500).json({
        error: 'Failed to verify user role',
        code: 'ROLE_LOOKUP_FAILED',
      });
    }
  };
}
