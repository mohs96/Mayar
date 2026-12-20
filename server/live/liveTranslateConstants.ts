export const LIVE_TRANSLATE_MODEL =
  String(process.env.GEMINI_LIVE_TRANSLATE_MODEL || '').trim() || 'gemini-4-live-translate';

export function isLiveTranslateConfigured(): boolean {
  return Boolean(String(process.env.GEMINI_API_KEY || '').trim());
}

export function getLiveTranslateWsUrl(): string {
  return String(process.env.LIVE_TRANSLATE_WS_URL || '').trim();
}

export function isLiveTranslateWsSupported(): boolean {
  if (!process.env.VERCEL) return true;
  return Boolean(getLiveTranslateWsUrl());
}

export const SUPPORTED_TRANSLATION_LANGUAGES = [
  { code: 'ar', labelAr: 'العربية', labelNative: 'العربية' },
  { code: 'en', labelAr: 'الإنجليزية', labelNative: 'English' },
  { code: 'fr', labelAr: 'الفرنسية', labelNative: 'Français' },
  { code: 'ku', labelAr: 'الكردية', labelNative: 'کوردی' },
  { code: 'tr', labelAr: 'التركية', labelNative: 'Türkçe' },
  { code: 'de', labelAr: 'الألمانية', labelNative: 'Deutsch' },
  { code: 'es', labelAr: 'الإسبانية', labelNative: 'Español' },
  { code: 'fa', labelAr: 'الفارسية', labelNative: 'فارسی' },
  { code: 'ru', labelAr: 'الروسية', labelNative: 'Русский' },
  { code: 'zh', labelAr: 'الصينية', labelNative: '中文' },
  { code: 'ja', labelAr: 'اليابانية', labelNative: '日本語' },
  { code: 'ko', labelAr: 'الكورية', labelNative: '한국어' },
] as const;

export const PRESET_VOICE_OPTIONS = [
  { id: 'mirror', labelAr: 'محاكاة نبرة المتحدث (تلقائي)' },
  { id: 'Kore', labelAr: 'Kore (صوت نسائي واضح)' },
  { id: 'Zephyr', labelAr: 'Zephyr (صوت متوازن هادئ)' },
  { id: 'Puck', labelAr: 'Puck (صوت حيوي)' },
  { id: 'Charon', labelAr: 'Charon (صوت رجالي عميق)' },
  { id: 'Fenrir', labelAr: 'Fenrir (صوت قوي)' },
] as const;

export const ALLOWED_LANG_CODES = new Set<string>(
  SUPPORTED_TRANSLATION_LANGUAGES.map((l) => l.code)
);

export const ALLOWED_VOICE_NAMES = new Set<string>(
  PRESET_VOICE_OPTIONS.filter((v) => v.id !== 'mirror').map((v) => v.id)
);
