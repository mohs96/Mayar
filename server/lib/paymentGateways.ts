import crypto from 'node:crypto';
import type { SubscriptionGatewayStatus } from '../../shared/subscriptionTypes';

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function signHs256Jwt(payload: Record<string, unknown>, secret: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

function verifyHs256Jwt<T extends Record<string, any>>(token: string, secret: string): T | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    if (header?.alg !== 'HS256') return null;

    const signingInput = `${parts[0]}.${parts[1]}`;
    const expectedSig = crypto.createHmac('sha256', secret).update(signingInput).digest();
    const providedSig = base64UrlDecode(parts[2]);

    if (
      expectedSig.length !== providedSig.length ||
      !crypto.timingSafeEqual(expectedSig, providedSig)
    ) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as T;
    if (typeof payload.exp === 'number' && payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function getZainCashConfig() {
  const merchantId = String(process.env.ZAINCASH_MERCHANT_ID || '').trim();
  const msisdn = String(process.env.ZAINCASH_MSISDN || '').trim();
  const secret = String(process.env.ZAINCASH_SECRET || '').trim();
  const isProd = String(process.env.ZAINCASH_PRODUCTION || '').trim().toLowerCase() === 'true';
  const enabled = Boolean(merchantId && msisdn && secret);
  const baseUrl = isProd ? 'https://api.zaincash.iq' : 'https://test.zaincash.iq';
  return { enabled, merchantId, msisdn, secret, isProd, baseUrl };
}

export function getCardGatewayConfig() {
  const provider = String(process.env.PAYMENT_CARD_PROVIDER || '').trim();
  const apiKey = String(process.env.PAYMENT_CARD_API_KEY || '').trim();
  const webhookSecret = String(process.env.PAYMENT_CARD_WEBHOOK_SECRET || '').trim();
  const checkoutUrl = String(process.env.PAYMENT_CARD_CHECKOUT_URL || '').trim();
  const enabled = Boolean(provider && apiKey && webhookSecret && checkoutUrl);
  return { enabled, provider, apiKey, webhookSecret, checkoutUrl };
}

export function getGatewayAvailability(
  manualPaymentsEnabled = true,
  cardProviderLabel = 'ماستركارد / كي كارد (QiCard)'
): SubscriptionGatewayStatus {
  const zc = getZainCashConfig();
  const card = getCardGatewayConfig();
  return {
    zaincashAutoEnabled: zc.enabled,
    cardAutoEnabled: card.enabled,
    cardProviderLabel,
    manualPaymentsEnabled,
  };
}

export function resolvePublicAppUrl(reqOrigin?: string | null): string {
  const configured = String(process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (reqOrigin && /^https?:\/\//i.test(reqOrigin)) {
    return reqOrigin.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

/**
 * Initiates a ZainCash Iraq Auto checkout session using official HS256 JWT API.
 */
export async function createZainCashCheckoutSession(params: {
  orderId: string;
  amountIqd: number;
  serviceType: string;
  redirectUrl: string;
}): Promise<{ checkoutUrl: string; providerTransactionId: string }> {
  const cfg = getZainCashConfig();
  if (!cfg.enabled) {
    throw new Error('بوابة زين كاش التلقائية غير مفعّلة حالياً. يرجى استخدام التحويل اليدوي.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const amount = Math.max(250, Math.round(params.amountIqd));

  const jwtToken = signHs256Jwt(
    {
      amount,
      serviceType: params.serviceType.slice(0, 60),
      msisdn: cfg.msisdn,
      orderId: params.orderId,
      redirectUrl: params.redirectUrl,
      iat: nowSec,
      exp: nowSec + 60 * 60 * 4,
    },
    cfg.secret
  );

  const body = new URLSearchParams({
    token: jwtToken,
    merchantId: cfg.merchantId,
    lang: 'ar',
  });

  const res = await fetch(`${cfg.baseUrl}/transaction/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.id) {
    throw new Error(data?.err?.msg || 'تعذر بدء جلسة الدفع عبر زين كاش. يرجى المحاولة لاحقاً.');
  }

  const providerTransactionId = String(data.id);
  const checkoutUrl = `${cfg.baseUrl}/transaction/pay?id=${encodeURIComponent(providerTransactionId)}`;
  return { checkoutUrl, providerTransactionId };
}

/**
 * Verifies ZainCash Iraq callback JWT token strictly using ZAINCASH_SECRET.
 */
export function verifyZainCashCallbackToken(token: string): {
  status: string;
  orderId: string;
  providerTransactionId: string;
  rawPayload: Record<string, any>;
} | null {
  const cfg = getZainCashConfig();
  if (!cfg.enabled || !token) return null;

  const payload = verifyHs256Jwt<Record<string, any>>(token, cfg.secret);
  if (!payload || !payload.orderid && !payload.orderId) return null;

  return {
    status: String(payload.status || '').toLowerCase(),
    orderId: String(payload.orderid || payload.orderId || ''),
    providerTransactionId: String(payload.id || payload.transactionId || ''),
    rawPayload: payload,
  };
}

/**
 * Initiates a pluggable MasterCard / Visa / QiCard Auto Checkout session.
 */
export async function createCardCheckoutSession(params: {
  orderId: string;
  amountIqd: number;
  description: string;
  customerEmail?: string | null;
  customerName?: string | null;
  returnUrl: string;
  webhookUrl: string;
}): Promise<{ checkoutUrl: string; providerRef: string }> {
  const cfg = getCardGatewayConfig();
  if (!cfg.enabled) {
    throw new Error('بوابة البطاقات التلقائية غير مفعّلة حالياً. يرجى استخدام التحويل اليدوي.');
  }

  const res = await fetch(cfg.checkoutUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      provider: cfg.provider,
      orderId: params.orderId,
      amount: Math.round(params.amountIqd),
      currency: 'IQD',
      description: params.description,
      customerEmail: params.customerEmail || undefined,
      customerName: params.customerName || undefined,
      returnUrl: params.returnUrl,
      webhookUrl: params.webhookUrl,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data: any = await res.json().catch(() => null);
  const redirectUrl = String(data?.checkoutUrl || data?.paymentUrl || data?.url || '');
  if (!res.ok || !redirectUrl || !/^https:\/\//i.test(redirectUrl)) {
    throw new Error(data?.error || 'تعذر إنشاء جلسة الدفع بالبطاقة حالياً.');
  }

  return {
    checkoutUrl: redirectUrl,
    providerRef: String(data?.reference || data?.id || params.orderId),
  };
}

/**
 * Verifies HMAC-SHA256 webhook signature from card gateway provider using timingSafeEqual.
 */
export function verifyCardWebhookSignature(rawBody: string, signatureHeader: string): boolean {
  const cfg = getCardGatewayConfig();
  if (!cfg.enabled || !signatureHeader) return false;

  const expected = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(rawBody)
    .digest('hex');

  const cleaned = signatureHeader.replace(/^sha256=/i, '').trim().toLowerCase();
  if (expected.length !== cleaned.length) return false;

  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(cleaned, 'utf8'));
  } catch {
    return false;
  }
}
