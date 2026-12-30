/** Theme preference persisted in the settings store. */
export type ThemePreference = 'light' | 'dark' | 'system';

/** Concrete theme after resolving `system` against the OS preference. */
export type ResolvedTheme = 'light' | 'dark';

/** Narrow an arbitrary stored value to a supported theme preference. */
export function normalizeTheme(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

/** Resolve a preference against the OS dark-mode preference. */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

/** Read the OS dark-mode preference. */
export function getSystemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Subscribe to OS dark-mode changes. Returns an unsubscribe function so a
 * `system` preference follows the OS live without a restart.
 */
export function watchSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/**
 * Apply the resolved theme to the document root. The `.dark` class drives the
 * Tailwind tokens; `color-scheme` makes native scrollbars and form controls
 * match the active theme.
 */
export function applyResolvedTheme(theme: ResolvedTheme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}
