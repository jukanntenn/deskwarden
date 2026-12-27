import { useTranslation } from 'react-i18next';

// The in-app logo is the generated Tauri icon set — the same artwork the OS
// shows in the taskbar / tray, so there is exactly one source of truth.
import logo from '../../src-tauri/icons/128x128.png';

interface HeaderProps {
  /** Show the language switcher (main window only). */
  showLanguageSwitch?: boolean;
  onLanguageChange?: (lang: 'en' | 'zh') => void;
  currentLanguage?: 'en' | 'zh';
}

/** App header: logo + name + language switch (spec 10 §3.4). */
export function Header({ showLanguageSwitch, onLanguageChange, currentLanguage }: HeaderProps) {
  const { t } = useTranslation();
  return (
    <header className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
      <div className="flex items-center gap-2">
        <img src={logo} alt="" aria-hidden className="h-7 w-7 shrink-0" />
        <h1 className="text-lg font-semibold">{t('common:app.name')}</h1>
      </div>
      {showLanguageSwitch && onLanguageChange && (
        <div className="flex gap-1 text-xs">
          <button
            type="button"
            className={
              'rounded px-2 py-1 ' +
              (currentLanguage === 'en'
                ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'text-[var(--color-muted-foreground)]')
            }
            onClick={() => onLanguageChange('en')}
          >
            EN
          </button>
          <button
            type="button"
            className={
              'rounded px-2 py-1 ' +
              (currentLanguage === 'zh'
                ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)]'
                : 'text-[var(--color-muted-foreground)]')
            }
            onClick={() => onLanguageChange('zh')}
          >
            中文
          </button>
        </div>
      )}
    </header>
  );
}
