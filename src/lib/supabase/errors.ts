export type SupabaseErrorCategory =
  | 'offline'
  | 'network'
  | 'not_configured'
  | 'auth'
  | 'rls_denied'
  | 'conflict'
  | 'validation'
  | 'not_found'
  | 'rate_limit'
  | 'server';

export class SupabaseAppError extends Error {
  readonly code: string;
  readonly category: SupabaseErrorCategory;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(params: {
    message: string;
    code: string;
    category: SupabaseErrorCategory;
    retryable?: boolean;
    status?: number;
    cause?: unknown;
  }) {
    super(params.message, params.cause ? { cause: params.cause } : undefined);
    this.name = 'SupabaseAppError';
    this.code = params.code;
    this.category = params.category;
    this.retryable = Boolean(params.retryable);
    this.status = params.status;
  }
}

export function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function onNetworkStatusChange(callback: (online: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleOnline = () => callback(true);
  const handleOffline = () => callback(false);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}

export function mapSupabaseError(err: unknown, fallbackMessage = 'حدث خطأ أثناء الاتصال بخدمة البيانات.'): SupabaseAppError {
  if (err instanceof SupabaseAppError) return err;

  if (!isBrowserOnline()) {
    return new SupabaseAppError({
      message: 'لا يوجد اتصال بالإنترنت حالياً. تحقق من الشبكة ثم حاول مجدداً.',
      code: 'OFFLINE',
      category: 'offline',
      retryable: true,
      cause: err,
    });
  }

  const raw = (err || {}) as Record<string, any>;
  const code = String(raw.code || raw.error_code || '');
  const status = typeof raw.status === 'number' ? raw.status : undefined;
  const msg = String(raw.message || raw.error_description || '').toLowerCase();

  // Network / fetch drop / timeout
  if (
    raw.name === 'AbortError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('econnreset')
  ) {
    return new SupabaseAppError({
      message: 'تعذر الوصول إلى الخادم بسبب انقطاع أو بطء الاتصال بالشبكة. يرجى المحاولة مرة أخرى.',
      code: code || 'NETWORK_ERROR',
      category: 'network',
      retryable: true,
      status,
      cause: err,
    });
  }

  // Rate limits
  if (status === 429 || code === 'over_request_rate_limit' || msg.includes('rate limit')) {
    return new SupabaseAppError({
      message: 'تم إرسال طلبات كثيرة جداً في وقت قصير. يرجى الانتظار قليلاً ثم المحاولة.',
      code: code || 'RATE_LIMITED',
      category: 'rate_limit',
      retryable: false,
      status: 429,
      cause: err,
    });
  }

  // Row Level Security / permission denied
  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 403 ||
    msg.includes('row-level security') ||
    msg.includes('permission denied')
  ) {
    return new SupabaseAppError({
      message: 'غير مصرح لك بالوصول إلى هذه البيانات أو تعديلها بموجب صلاحيات الحساب.',
      code: code || 'RLS_DENIED',
      category: 'rls_denied',
      retryable: false,
      status: 403,
      cause: err,
    });
  }

  // Auth errors
  if (msg.includes('invalid login credentials')) {
    return new SupabaseAppError({
      message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
      code: code || 'INVALID_CREDENTIALS',
      category: 'auth',
      retryable: false,
      status: 401,
      cause: err,
    });
  }

  if (msg.includes('email not confirmed')) {
    return new SupabaseAppError({
      message: 'يرجى تأكيد بريدك الإلكتروني عبر الرابط المرسل قبل تسجيل الدخول.',
      code: code || 'EMAIL_NOT_CONFIRMED',
      category: 'auth',
      retryable: false,
      status: 401,
      cause: err,
    });
  }

  if (msg.includes('user already registered') || code === 'user_already_exists') {
    return new SupabaseAppError({
      message: 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول أو استعادة كلمة المرور.',
      code: code || 'USER_EXISTS',
      category: 'conflict',
      retryable: false,
      status: 409,
      cause: err,
    });
  }

  if (msg.includes('jwt expired') || msg.includes('invalid jwt') || status === 401) {
    return new SupabaseAppError({
      message: 'انتهت صلاحية جلسة الدخول. يرجى تسجيل الدخول مجدداً.',
      code: code || 'SESSION_EXPIRED',
      category: 'auth',
      retryable: false,
      status: 401,
      cause: err,
    });
  }

  // Unique / conflict
  if (code === '23505' || status === 409) {
    return new SupabaseAppError({
      message: 'السجل موجود مسبقاً أو يتعارض مع بيانات مسجلة.',
      code: code || 'CONFLICT',
      category: 'conflict',
      retryable: false,
      status: 409,
      cause: err,
    });
  }

  // Not found
  if (code === 'PGRST116' || status === 404) {
    return new SupabaseAppError({
      message: 'البيانات المطلوبة غير موجودة.',
      code: code || 'NOT_FOUND',
      category: 'not_found',
      retryable: false,
      status: 404,
      cause: err,
    });
  }

  // Server 5xx
  if (status && status >= 500) {
    return new SupabaseAppError({
      message: 'تواجه الخدمة ضغطاً مؤقتاً. يرجى المحاولة بعد قليل.',
      code: code || 'SERVER_ERROR',
      category: 'server',
      retryable: true,
      status,
      cause: err,
    });
  }

  return new SupabaseAppError({
    message: fallbackMessage,
    code: code || 'UNKNOWN_ERROR',
    category: 'server',
    retryable: false,
    status,
    cause: err,
  });
}

/**
 * Bounded retry wrapper ONLY for idempotent reads and transient network/5xx errors.
 * Never retries auth, RLS, conflict, or validation errors.
 */
export async function withSupabaseRetry<T>(
  operation: () => Promise<T>,
  options?: { maxAttempts?: number; baseDelayMs?: number }
): Promise<T> {
  const maxAttempts = Math.min(3, Math.max(1, options?.maxAttempts ?? 2));
  const baseDelayMs = Math.max(500, options?.baseDelayMs ?? 600);

  let lastError: SupabaseAppError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      const mapped = mapSupabaseError(err);
      lastError = mapped;
      if (!mapped.retryable || attempt >= maxAttempts) {
        throw mapped;
      }
      const jitter = Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt + jitter));
    }
  }
  throw lastError!;
}
