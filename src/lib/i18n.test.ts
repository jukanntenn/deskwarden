import { describe, expect, it } from 'vitest';

import i18n, { initI18n, normalizeLanguage, setLanguage } from './i18n';

describe('normalizeLanguage', () => {
  it.each(['zh', 'zh-CN', 'ZH-TW', 'zh-Hans'])('maps %s to zh', (tag) => {
    expect(normalizeLanguage(tag)).toBe('zh');
  });

  it.each(['en', 'en-US', 'fr', '', null, undefined])('maps %s to en', (tag) => {
    expect(normalizeLanguage(tag)).toBe('en');
  });
});

describe('initI18n', () => {
  it('is idempotent and exposes every namespace', async () => {
    const first = await initI18n();
    const second = await initI18n();
    expect(first).toBe(i18n);
    expect(second).toBe(i18n);
    expect(i18n.t('common:app.name')).toBe('Deskwarden');
    expect(i18n.t('vault:login.title')).toBe('Welcome back');
    expect(i18n.t('settings:title')).toBe('Settings');
    expect(i18n.t('errors:ioError')).toBe('An I/O error occurred.');
  });
});

describe('setLanguage', () => {
  it('persists the choice, updates <html lang> and switches translations', async () => {
    await setLanguage('zh');
    expect(localStorage.getItem('deskwarden-lang')).toBe('zh');
    expect(document.documentElement.lang).toBe('zh');
    expect(i18n.t('common:actions.cancel')).toBe('取消');

    await setLanguage('en');
    expect(localStorage.getItem('deskwarden-lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.t('common:actions.cancel')).toBe('Cancel');
  });
});
