export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallListener = (state: {
  canInstall: boolean;
  isStandalone: boolean;
  isIOS: boolean;
}) => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<InstallListener>();
let initialized = false;

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');
}

function notifyListeners(): void {
  const snapshot = getPwaInstallState();
  for (const cb of listeners) cb(snapshot);
}

export function getPwaInstallState(): {
  canInstall: boolean;
  isStandalone: boolean;
  isIOS: boolean;
} {
  return {
    canInstall: Boolean(deferredPrompt) && !installed && !checkIsStandalone(),
    isStandalone: installed || checkIsStandalone(),
    isIOS: checkIsIOS(),
  };
}

export function subscribePwaInstallState(cb: InstallListener): () => void {
  listeners.add(cb);
  cb(getPwaInstallState());
  return () => {
    listeners.delete(cb);
  };
}

export async function triggerPwaInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  try {
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      installed = true;
      deferredPrompt = null;
      notifyListeners();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function registerMiyarPwa(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    notifyListeners();
  });

  // Only register Service Worker in production builds to avoid stale dev caches
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {
          // Silently fail if browser blocks SW (e.g., private iframe sandbox)
        });
    });
  }
}
