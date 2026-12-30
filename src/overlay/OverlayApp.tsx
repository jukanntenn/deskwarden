import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';

import { autofillInject, overlayHide, settingsGet, vaultListItems } from '../lib/settings';
import { normalizeLanguage, setLanguage } from '../lib/i18n';
import { useTheme } from '../lib/theme-provider';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import type { AutofillAction, CipherSummary } from '../lib/types';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FillingProgress } from './FillingProgress';
import { ItemList, clampSelection, filterItems, itemAtSelection } from './ItemList';
import { OverlayStatus } from './OverlayStatus';
import { SearchBox } from './SearchBox';
import { useOverlayMachine } from './useOverlayMachine';

export function OverlayApp() {
  const { t, i18n } = useTranslation();
  const { resolvedTheme } = useTheme();
  const { handleError } = useErrorHandler();
  const queryClient = useQueryClient();
  const [machineState, dispatch] = useOverlayMachine();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  // Bumped on every summon so the search input can re-take focus (the
  // overlay window is reused, so the input loses focus while hidden).
  const [focusSignal, setFocusSignal] = useState(0);
  // Synchronous single-flight latch for a fill. `machineState` only reflects
  // the dispatch after React re-renders, so two triggers arriving in the same
  // frame (double-click, click + Enter, key repeat) could otherwise both pass
  // the state check and inject the secret twice into the target.
  const injectionInFlight = useRef(false);

  // Vault items: cached on the Rust side, served instantly on cache hit.
  const {
    data: items = [],
    error,
    isLoading,
    isFetching,
    refetch,
  } = useQuery<CipherSummary[]>({
    queryKey: ['vault-items'],
    queryFn: vaultListItems,
  });

  // The list the user actually sees: the raw cache filtered by the query.
  // Keyboard navigation and Enter operate on this order (spec 07 §3.4).
  const filtered = useMemo(() => filterItems(items, query), [items, query]);

  useEffect(() => {
    if (error) handleError(error);
  }, [error, handleError]);

  // The overlay shares the persisted language with the main window. Apply it
  // on mount so a freshly opened overlay never starts in the wrong locale.
  useEffect(() => {
    let active = true;
    settingsGet()
      .then((settings) => {
        if (!active || !settings.language) return;
        const stored = normalizeLanguage(settings.language);
        if (stored !== normalizeLanguage(i18n.language)) {
          void setLanguage(stored);
        }
      })
      .catch(() => {
        // The overlay still works with the detected language.
      });
    return () => {
      active = false;
    };
  }, [i18n]);

  // Listen for `overlay:opened` (emitted by the Rust summon flow) to reset
  // state, refetch the vault list (the hidden window may have loaded while
  // locked), and drive the state machine into the visible state.
  useEffect(() => {
    const unlistenP = listen<{ direction: 'up' | 'down' }>('overlay:opened', () => {
      setQuery('');
      setSelected(0);
      // Re-focus the search box: the window is reused across summons and the
      // input does not keep focus while the overlay is hidden (spec 10 §3.4).
      setFocusSignal((n) => n + 1);
      // Always refresh on summon: the hidden webview may have been mounted
      // before unlock (when the list is served empty), so an event-driven
      // refetch beats relying on window-focus heuristics.
      void queryClient.invalidateQueries({ queryKey: ['vault-items'] });
      dispatch({ type: 'SUMMON' });
      dispatch({ type: 'SHOWN' });
    });
    return () => {
      unlistenP.then((fn) => fn()).catch(() => {});
    };
  }, [dispatch, queryClient]);

  // Query changes drive the searching state.
  useEffect(() => {
    if (machineState === 'visible' || machineState === 'searching') {
      dispatch({ type: 'SEARCH' });
    }
  }, [query, machineState, dispatch]);

  // Keep the keyboard selection inside the filtered list when the query
  // narrows it, so Enter can never target a cipher that is not on screen.
  useEffect(() => {
    setSelected((i) => clampSelection(i, filtered.length));
  }, [filtered.length]);

  // Resolve the action for a given keystroke. Modifier keys select less
  // common actions; bare Enter/click defaults to password — the single-field
  // case (sudo, a lone password box) is the most common target. When the
  // cipher has no username, username actions degrade to password so the
  // keystroke never no-ops.
  const actionFor = useCallback(
    (
      item: CipherSummary,
      e: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }
    ): AutofillAction => {
      const hasUsername = !!item.username;
      if (e.ctrlKey || e.metaKey) {
        return hasUsername ? 'username_then_password' : 'password';
      }
      if (e.altKey) {
        return hasUsername ? 'username' : 'password';
      }
      return 'password';
    },
    []
  );

  const handleSelect = useCallback(
    async (item: CipherSummary, action: AutofillAction = 'password') => {
      // One fill at a time: a second trigger while `bw get` is still running
      // must be ignored, not queued — two concurrent fills would each hide
      // the overlay, restore focus and type the password, so the target input
      // receives the secret twice in a row (wrong password / duplicated text).
      if (injectionInFlight.current) return;
      injectionInFlight.current = true;
      dispatch({ type: 'SELECT' });
      dispatch({ type: 'INJECT_START' });
      let injected = false;
      try {
        // The Rust side hides the overlay just before injecting (so the
        // foreground returns to the target input), resolves the action's
        // fields, and types. Keeping the overlay visible during the bw get
        // lets the progress bar render and any error toast stay on screen —
        // the backend owns the hide/inject ordering (spec 06 §3.4).
        await autofillInject(item.id, action);
        injected = true;
      } catch (e) {
        handleError(e);
      }
      if (injected) {
        try {
          await overlayHide();
        } finally {
          injectionInFlight.current = false;
          dispatch({ type: 'INJECT_DONE' });
          dispatch({ type: 'HIDE' });
        }
      } else {
        // A failed fill (e.g. UIPI-blocked elevated target) leaves the
        // overlay on screen so the error toast with its remediation
        // suggestion stays readable and the user can retry or press Esc.
        injectionInFlight.current = false;
        dispatch({ type: 'INJECT_FAILED' });
      }
    },
    [dispatch, handleError]
  );

  const handleEscape = useCallback(() => {
    // Keep the overlay (and the in-flight progress) alive until the fill
    // finishes so the user cannot start interacting with the target while the
    // secret is still queued for injection.
    if (injectionInFlight.current) return;
    void overlayHide();
  }, []);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Keys belonging to an IME composition (e.g. Enter committing a
      // Chinese candidate) must not trigger a fill or close the overlay.
      if (e.isComposing || e.key === 'Process') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleEscape();
        return;
      }
      if (injectionInFlight.current) return;
      // Guard against an empty list (vault still loading, nothing matches the
      // query, or genuinely empty): the selection would point at a cipher
      // that is not on screen.
      if (filtered.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelected((i) => clampSelection(i + 1, filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected((i) => clampSelection(i - 1, filtered.length));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        // Resolve against the *filtered* order — the same list the user sees
        // and navigates with ↑↓. Nothing selected (loading / empty / no
        // matches) simply does nothing.
        const item = itemAtSelection(items, query, selected);
        if (item) void handleSelect(item, actionFor(item, e));
      }
    },
    [filtered.length, handleEscape, items, query, selected, handleSelect, actionFor]
  );

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  // The overlay is only ever summoned when the vault is unlocked (the Rust
  // summon flow checks `session::is_set()` and bails to the unlock screen
  // otherwise — spec 05 §3.3). So `unlocked` is the only reachable status
  // here; there is no need to subscribe to `vault:state-changed` from the
  // overlay window.
  return (
    <ErrorBoundary>
      <Toaster position="top-center" theme={resolvedTheme} richColors />
      <div className="flex h-screen w-screen overflow-hidden bg-transparent p-2">
        <div className="border-border bg-card text-card-foreground shadow-overlay animate-scale-in relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-2xl border">
          <SearchBox
            value={query}
            onChange={setQuery}
            onEscape={handleEscape}
            focusSignal={focusSignal}
          />
          <ItemList
            items={items}
            query={query}
            selectedIndex={selected}
            onSelect={handleSelect}
            loading={isLoading || (isFetching && items.length === 0)}
            error={Boolean(error)}
            onRetry={() => void refetch()}
          />
          <OverlayStatus
            total={items.length}
            shown={filtered.length}
            filtering={query.trim().length > 0}
          />
          {machineState === 'injecting' && <FillingProgress />}
          <span className="sr-only">{String(t('common:app.name'))}</span>
        </div>
      </div>
    </ErrorBoundary>
  );
}
