import {
  FirebaseOAuthConfigValidation,
  validateFirebaseGoogleOAuthConfig,
} from '../firebase/config';

declare global {
  interface Window {
    gapi?: any;
    google?: any;
  }
}

const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_DISCOVERY_DOC =
  'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest';

let gapiScriptPromise: Promise<void> | null = null;
let gisScriptPromise: Promise<void> | null = null;
let gapiClientInitPromise: Promise<{
  gapiClientReady: boolean;
  gapiDriveReady: boolean;
  pickerReady: boolean;
}> | null = null;

function waitForExternalScript(
  src: string,
  isGlobalReady: () => boolean,
  errorMessage: string,
  timeoutMs = 15000
): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required'));
  }
  if (isGlobalReady()) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;

    const cleanup = () => {
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.defer = true;
      if (src === GAPI_SCRIPT_SRC) {
        script.crossOrigin = 'anonymous';
      }
      document.head.appendChild(script);
    }

    script.addEventListener(
      'load',
      () => {
        if (isGlobalReady()) {
          succeed();
        }
      },
      { once: true }
    );
    script.addEventListener(
      'error',
      () => {
        fail(new Error(errorMessage));
      },
      { once: true }
    );

    // Poll briefly in case the <script> tag from index.html finished loading before listener registration
    pollTimer = window.setInterval(() => {
      if (isGlobalReady()) {
        succeed();
      }
    }, 100);

    timeoutTimer = window.setTimeout(() => {
      if (isGlobalReady()) {
        succeed();
      } else {
        fail(new Error(errorMessage));
      }
    }, timeoutMs);
  });
}

export async function ensureGapiScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.gapi?.load) return;

  if (!gapiScriptPromise) {
    gapiScriptPromise = waitForExternalScript(
      GAPI_SCRIPT_SRC,
      () => Boolean(window.gapi?.load),
      'تعذر تحميل مكتبة Google API Client (gapi). تحقق من اتصال الإنترنت أو تعطيل مانع الإعلانات.'
    ).catch((err) => {
      gapiScriptPromise = null;
      throw err;
    });
  }

  return gapiScriptPromise;
}

export async function ensureGoogleIdentityLoaded(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.google?.accounts?.oauth2?.initTokenClient) return;

  if (!gisScriptPromise) {
    gisScriptPromise = waitForExternalScript(
      GIS_SCRIPT_SRC,
      () => Boolean(window.google?.accounts?.oauth2?.initTokenClient),
      'تعذر تحميل مكتبة Google Identity Services (GIS).'
    ).catch((err) => {
      gisScriptPromise = null;
      throw err;
    });
  }

  return gisScriptPromise;
}

/**
 * Initializes gapi (`client` + `picker` + Drive v3 discovery doc) without passing
 * any API key to PickerBuilder, and validates Firebase OAuth configuration.
 */
export async function initializeGapiForDrive(): Promise<{
  gapiClientReady: boolean;
  gapiDriveReady: boolean;
  pickerReady: boolean;
}> {
  if (typeof window === 'undefined') {
    return { gapiClientReady: false, gapiDriveReady: false, pickerReady: false };
  }

  if (
    window.gapi?.client &&
    window.gapi?.client?.drive &&
    window.google?.picker
  ) {
    return {
      gapiClientReady: true,
      gapiDriveReady: true,
      pickerReady: true,
    };
  }

  if (!gapiClientInitPromise) {
    gapiClientInitPromise = (async () => {
      await ensureGapiScriptLoaded();

      await new Promise<void>((resolve, reject) => {
        window.gapi.load('client:picker', {
          callback: () => resolve(),
          onerror: () =>
            reject(new Error('تعذر تحميل وحدات gapi (client & picker).')),
          timeout: 15000,
          ontimeout: () =>
            reject(new Error('انتهت مهلة تحميل وحدات Google API (gapi).')),
        });
      });

      let gapiClientReady = Boolean(window.gapi?.client);
      let gapiDriveReady = Boolean(window.gapi?.client?.drive);

      if (window.gapi?.client?.init && !gapiDriveReady) {
        try {
          await window.gapi.client.init({
            discoveryDocs: [DRIVE_DISCOVERY_DOC],
          });
          gapiClientReady = true;
          gapiDriveReady = Boolean(window.gapi?.client?.drive);
        } catch (initErr) {
          // Non-fatal fallback: try loading drive v3 discovery explicitly
          if (window.gapi?.client?.load) {
            try {
              await window.gapi.client.load('drive', 'v3');
              gapiDriveReady = Boolean(window.gapi?.client?.drive);
            } catch {
              console.warn('gapi.client.drive discovery fallback skipped:', initErr);
            }
          }
        }
      }

      const pickerReady = Boolean(window.google?.picker);
      return { gapiClientReady, gapiDriveReady, pickerReady };
    })().catch((err) => {
      gapiClientInitPromise = null;
      throw err;
    });
  }

  return gapiClientInitPromise;
}

/**
 * Keeps gapi.client's active OAuth2 token synchronized with our in-memory
 * Workspace token so gapi.client.drive calls & Picker always share the active grant.
 */
export function syncGapiAccessToken(accessToken: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.gapi?.client?.setToken) {
      window.gapi.client.setToken(
        accessToken ? { access_token: accessToken } : null
      );
    }
  } catch {
    // Ignore if gapi.client is not yet loaded
  }
}

export interface GapiAndOAuthDiagnostics {
  firebaseConfigStatus: FirebaseOAuthConfigValidation;
  gapiLoaded: boolean;
  gapiClientReady: boolean;
  gapiDriveReady: boolean;
  pickerReady: boolean;
  gisReady: boolean;
  currentOrigin: string;
  authorizedScope: string;
}

export async function runGapiAndFirebaseOAuthDiagnostics(): Promise<GapiAndOAuthDiagnostics> {
  const firebaseConfigStatus = validateFirebaseGoogleOAuthConfig();

  let gapiClientReady = false;
  let gapiDriveReady = false;
  let pickerReady = false;
  let gisReady = false;

  try {
    const gapiStatus = await initializeGapiForDrive();
    gapiClientReady = gapiStatus.gapiClientReady;
    gapiDriveReady = gapiStatus.gapiDriveReady;
    pickerReady = gapiStatus.pickerReady;
  } catch {
    // Diagnostics report actual false flags cleanly without throwing
  }

  try {
    await ensureGoogleIdentityLoaded();
    gisReady = Boolean(window.google?.accounts?.oauth2?.initTokenClient);
  } catch {
    gisReady = false;
  }

  return {
    firebaseConfigStatus,
    gapiLoaded: typeof window !== 'undefined' && Boolean(window.gapi?.load),
    gapiClientReady,
    gapiDriveReady,
    pickerReady,
    gisReady,
    currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    authorizedScope: 'https://www.googleapis.com/auth/drive.file',
  };
}
