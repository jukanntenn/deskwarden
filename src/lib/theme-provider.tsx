import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useErrorHandler } from './errors/useErrorHandler';
import { settingsGet, settingsUpdate } from './settings';
import {
  applyResolvedTheme,
  getSystemPrefersDark,
  normalizeTheme,
  resolveTheme,
  watchSystemTheme,
  type ResolvedTheme,
  type ThemePreference,
} from './theme';

interface ThemeContextValue {
  /** The user's preference (`light` | `dark` | `system`). */
  theme: ThemePreference;
  /** The concrete theme currently applied to the document. */
  resolvedTheme: ResolvedTheme;
  /** Optimistically apply + persist a preference; reverts on failure. */
  setTheme: (theme: ThemePreference) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Loads the persisted theme preference, applies it to the document root and
 * keeps `system` in sync with the OS. Shared by the main window and overlay.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { handleError } = useErrorHandler();
  const [theme, setThemeState] = useState<ThemePreference>('system');
  const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const resolvedTheme = resolveTheme(theme, systemDark);

  useEffect(() => {
    applyResolvedTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => watchSystemTheme(setSystemDark), []);

  useEffect(() => {
    let active = true;
    settingsGet()
      .then((settings) => {
        if (active) setThemeState(normalizeTheme(settings.theme));
      })
      .catch(() => {
        // A settings read failure keeps the system default; nothing to do.
      });
    return () => {
      active = false;
    };
  }, []);

  const setTheme = useCallback(
    async (next: ThemePreference) => {
      const previous = themeRef.current;
      setThemeState(next);
      try {
        await settingsUpdate({ theme: next });
      } catch (error) {
        setThemeState(previous);
        handleError(error);
      }
    },
    [handleError]
  );

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

/** Access the active theme. Must be used inside a `ThemeProvider`. */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
