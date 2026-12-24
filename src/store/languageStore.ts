import { create } from 'zustand';

export type AppLanguage = 'ar' | 'en';
export type TextDirection = 'rtl' | 'ltr';

const STORAGE_KEY = 'miyar_lang';

function readStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'ar';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar';
  }
}

function writeStoredLanguage(lang: AppLanguage) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function applyLanguageToDocument(lang: AppLanguage) {
  if (typeof document === 'undefined') return;
  const dir: TextDirection = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = lang;
  document.documentElement.dir = dir;
}

interface LanguageState {
  language: AppLanguage;
  dir: TextDirection;
  isRtl: boolean;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
}

const initialLanguage: AppLanguage = readStoredLanguage();
applyLanguageToDocument(initialLanguage);

export const useLanguageStore = create<LanguageState>((set, get) => ({
  language: initialLanguage,
  dir: initialLanguage === 'ar' ? 'rtl' : 'ltr',
  isRtl: initialLanguage === 'ar',
  setLanguage: (lang: AppLanguage) => {
    const normalized: AppLanguage = lang === 'en' ? 'en' : 'ar';
    writeStoredLanguage(normalized);
    applyLanguageToDocument(normalized);
    set({
      language: normalized,
      dir: normalized === 'ar' ? 'rtl' : 'ltr',
      isRtl: normalized === 'ar',
    });
  },
  toggleLanguage: () => {
    const next: AppLanguage = get().language === 'ar' ? 'en' : 'ar';
    get().setLanguage(next);
  },
}));

export function initLanguageSync() {
  const current = readStoredLanguage();
  applyLanguageToDocument(current);
  const store = useLanguageStore.getState();
  if (store.language !== current) {
    store.setLanguage(current);
  }
}
