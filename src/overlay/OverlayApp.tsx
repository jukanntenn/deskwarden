import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';

import { autofillInject, overlayHide, vaultListItems } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import type { AutofillAction, CipherSummary } from '../lib/types';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FillingProgress } from './FillingProgress';
import { ItemList } from './ItemList';
import { OverlayStatus } from './OverlayStatus';
import { SearchBox } from './SearchBox';
import { useOverlayMachine } from './useOverlayMachine';

export function OverlayApp() {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const queryClient = useQueryClient();
  const [machineState, dispatch] = useOverlayMachine();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  // Vault items: cached on the Rust side, served instantly on cache hit.
  const { data: items = [], error } = useQuery<CipherSummary[]>({
    queryKey: ['vault-items'],
    queryFn: vaultListItems,
  });

  useEffect(() => {
    if (error) handleError(error);
  }, [error, handleError]);

  // Listen for `overlay:opened` (emitted by the Rust summon flow) to reset
  // state, refetch the vault list (the hidden window may have loaded while
  // locked), and drive the state machine into the visible state.
  useEffect(() => {
    const unlistenP = listen<{ direction: 'up' | 'down' }>('overlay:opened', () => {
      setQuery('');
      setSelected(0);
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
      dispatch({ type: 'SELECT' });
      dispatch({ type: 'INJECT_START' });
      try {
        // The Rust side hides the overlay just before injecting (so the
        // foreground returns to the target input), resolves the action's
        // fields, and types. Keeping the overlay visible during the bw get
        // lets the progress bar render and any error toast stay on screen —
        // the backend owns the hide/inject ordering (spec 06 §3.4).
        await autofillInject(item.id, action);
      } catch (e) {
        handleError(e);
      } finally {
        await overlayHide();
        dispatch({ type: 'INJECT_DONE' });
        dispatch({ type: 'HIDE' });
      }
    },
    [dispatch, handleError]
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Guard against an empty list (vault still loading or genuinely empty):
      // `items[selected]` would be `undefined` and crash `handleSelect`.
      if (items.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelected((i) => Math.min(i + 1, items.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = items[selected];
        if (item) handleSelect(item, actionFor(item, e));
      }
    },
    [items, selected, handleSelect, actionFor]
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
      <Toaster position="top-center" />
      <div className="flex h-screen flex-col bg-[var(--color-card)] text-[var(--color-card-foreground)]">
        <SearchBox value={query} onChange={setQuery} onEscape={overlayHide} />
        <ItemList items={items} query={query} selectedIndex={selected} onSelect={handleSelect} />
        <OverlayStatus state="unlocked" hotkeyHint={t('vault:navigation')} />
        {machineState === 'injecting' && <FillingProgress done={false} />}
        <span className="sr-only">{String(t('common:app.name'))}</span>
      </div>
    </ErrorBoundary>
  );
}
