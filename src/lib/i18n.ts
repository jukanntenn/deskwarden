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
export const DEFAULT_LANGUAGE = 'en';

const resources = {
  en: { common: enCommon, vault: enVault, errors: enErrors, settings: enSettings },
  zh: { common: zhCommon, vault: zhVault, errors: zhErrors, settings: zhSettings },
};

let initialized = false;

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
      ns: NAMESPACES,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      detection: {
        order: ['querystring', 'localStorage', 'navigator'],
        lookupLocalStorage: 'deskwarden-lang',
        lookupQuerystring: 'lang',
      },
    });
  return i18n;
}

/** Switch the active language and persist it (spec 14 §3.6). */
export async function setLanguage(lang: 'en' | 'zh'): Promise<void> {
  localStorage.setItem('deskwarden-lang', lang);
  await i18n.changeLanguage(lang);
}

export default i18n;
