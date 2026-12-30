import { useTranslation } from 'react-i18next';
import { Globe, Monitor, Moon, Sun } from 'lucide-react';

// The in-app logo is the generated Tauri icon set — the same artwork the OS
// shows in the taskbar / tray, so there is exactly one source of truth.
import logo from '../../src-tauri/icons/128x128.png';
import { useTheme } from '../lib/theme-provider';
import type { ThemePreference } from '../lib/theme';
import type { VaultState } from '../lib/types';
import { cn } from '../lib/utils';
import { SelectField, type SelectOption } from './ui/select';

interface HeaderProps {
  /** Active UI language, owned by the app shell. */
  currentLanguage: 'en' | 'zh';
  onLanguageChange: (lang: 'en' | 'zh') => void;
  /** Current vault session state, shown as a compact status pill. */
  vaultState?: VaultState;
}

const STATE_DOT: Record<VaultState, string> = {
  unauthenticated: 'bg-muted-foreground/50',
  locked: 'bg-warning',
  unlocked: 'bg-success',
};

const STATE_KEY: Record<VaultState, string> = {
  unauthenticated: 'common:vaultState.unauthenticated',
  locked: 'common:vaultState.locked',
  unlocked: 'common:vaultState.unlocked',
};

/**
 * App navbar: brand lockup, vault status pill and the two global preference
 * controls — theme (light / dark / system, with icons) and language. These
 * are the single place to change either preference (spec 10 §3.4).
 */
export function Header({ currentLanguage, onLanguageChange, vaultState }: HeaderProps) {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();

  const themeOptions: SelectOption[] = [
    {
      value: 'light',
      label: t('settings:theme.light'),
      icon: <Sun className="h-3.5 w-3.5" aria-hidden />,
    },
    {
      value: 'dark',
      label: t('settings:theme.dark'),
      icon: <Moon className="h-3.5 w-3.5" aria-hidden />,
    },
    {
      value: 'system',
      label: t('settings:theme.system'),
      icon: <Monitor className="h-3.5 w-3.5" aria-hidden />,
    },
  ];

  const languageOptions: SelectOption[] = [
    {
      value: 'en',
      label: t('settings:language.en'),
      icon: <Globe className="h-3.5 w-3.5" aria-hidden />,
    },
    {
      value: 'zh',
      label: t('settings:language.zh'),
      icon: <Globe className="h-3.5 w-3.5" aria-hidden />,
    },
  ];

  return (
    <header className="border-border bg-card/75 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <img src={logo} alt="" aria-hidden className="h-8 w-8 shrink-0 rounded-[10px] shadow-xs" />
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="text-[15px] font-semibold tracking-tight whitespace-nowrap">
            {t('common:app.name')}
          </h1>
          <span className="text-muted-foreground hidden truncate text-xs sm:inline">
            {t('common:app.tagline')}
          </span>
        </div>
        {vaultState && (
          <span className="border-border bg-muted/70 text-muted-foreground hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium sm:inline-flex">
            <span className={cn('h-1.5 w-1.5 rounded-full', STATE_DOT[vaultState])} aria-hidden />
            {t(STATE_KEY[vaultState])}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <SelectField
          aria-label={t('settings:theme.label')}
          className="h-9 w-[132px] text-[13px]"
          value={theme}
          onValueChange={(value) => {
            void setTheme(value as ThemePreference);
          }}
          options={themeOptions}
        />
        <span aria-hidden className="bg-border mx-0.5 h-5 w-px" />
        <SelectField
          aria-label={t('settings:language.label')}
          className="h-9 w-[116px] text-[13px]"
          value={currentLanguage}
          onValueChange={(value) => onLanguageChange(value as 'en' | 'zh')}
          options={languageOptions}
        />
      </div>
    </header>
  );
}
