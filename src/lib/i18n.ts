import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';

import enCommon from '../locales/en/common.json';
import enVault from '../locales/en/vault.json';
import enErrors from '../locales/en/errors.json';
import enSettings from '../locales/en/settings.json';
import zhCommon from '../locales/zh/common.json';
import zhVault from '../locales/zh/vault.json';
import zhErrors from '../locales/zh/errors.json';
import zhSettings from '../locales/zh/settings.json';

export const NAMESPACES = ['common', 'vault', 'errors', 'settings'] as const;
export const SUPPORTED_LANGUAGES = ['en', 'zh'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'en';
export const LANGUAGE_STORAGE_KEY = 'deskwarden-lang';

const resources = {
  en: { common: enCommon, vault: enVault, errors: enErrors, settings: enSettings },
  zh: { common: zhCommon, vault: zhVault, errors: zhErrors, settings: zhSettings },
};

let initialized = false;

/** Narrow any detected / stored locale tag to a supported language. */
export function normalizeLanguage(language: string | null | undefined): Language {
  return language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/** Initialize i18next. Safe to call multiple times (idempotent). */
export async function initI18n(): Promise<typeof i18n> {
  if (initialized) return i18n;
  initialized = true;
  await i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources,
      fallbackLng: DEFAULT_LANGUAGE,
      supportedLngs: [...SUPPORTED_LANGUAGES],
      ns: NAMESPACES,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      detection: {
        order: ['querystring', 'localStorage', 'navigator'],
        lookupLocalStorage: LANGUAGE_STORAGE_KEY,
        lookupQuerystring: 'lang',
      },
    });
  document.documentElement.lang = normalizeLanguage(i18n.language);
  return i18n;
}

/**
 * Switch the active language, persist it for the next launch and keep the
 * document `lang` attribute in sync for assistive technology.
 */
export async function setLanguage(language: Language): Promise<void> {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  document.documentElement.lang = language;
  await i18n.changeLanguage(language);
}

export default i18n;
