import { useCallback } from 'react';
import { ar, type TranslationDictionary } from './translations/ar';
import { en } from './translations/en';
import {
  useLanguageStore,
  type AppLanguage,
  type TextDirection,
} from '../store/languageStore';

export type { AppLanguage, TextDirection, TranslationDictionary };

const DICTIONARIES: Record<AppLanguage, TranslationDictionary> = {
  ar,
  en,
};

type PrimitiveParams = Record<string, string | number | boolean | null | undefined>;

function resolveNestedKey(dict: TranslationDictionary, key: string): string | null {
  const parts = key.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  return typeof current === 'string' ? current : null;
}

function interpolate(template: string, params?: PrimitiveParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, token: string) => {
    const value = params[token];
    return value === undefined || value === null ? `{${token}}` : String(value);
  });
}

/**
 * Translate a dot-delimited key using the specified language with safe Arabic fallback.
 */
export function translate(
  lang: AppLanguage,
  key: string,
  params?: PrimitiveParams
): string {
  const raw =
    resolveNestedKey(DICTIONARIES[lang], key) ??
    resolveNestedKey(DICTIONARIES.ar, key) ??
    key;
  return interpolate(raw, params);
}

/**
 * Returns localized curriculum/database field text, safely falling back to Arabic
 * when English content has not been authored yet.
 */
export function getLocalizedField(
  arText?: string,
  enText?: string,
  lang?: AppLanguage
): string {
  const activeLang: AppLanguage = lang ?? useLanguageStore.getState().language;
  if (activeLang === 'en' && typeof enText === 'string' && enText.trim().length > 0) {
    return enText;
  }
  return arText ?? enText ?? '';
}

export function useTranslation() {
  const language = useLanguageStore((s) => s.language);
  const dir = useLanguageStore((s) => s.dir);
  const isRtl = useLanguageStore((s) => s.isRtl);
  const setLanguage = useLanguageStore((s) => s.setLanguage);
  const toggleLanguage = useLanguageStore((s) => s.toggleLanguage);

  const t = useCallback(
    (key: string, params?: PrimitiveParams): string => translate(language, key, params),
    [language]
  );

  return { t, language, dir, isRtl, setLanguage, toggleLanguage };
}
