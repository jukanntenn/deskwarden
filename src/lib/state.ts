import { atom } from 'jotai';
import { QueryClient } from '@tanstack/react-query';

import type { VaultState } from './types';

/** UI atoms (spec 07 §5.7). */
export const themeAtom = atom<'light' | 'dark' | 'system'>('system');
export const languageAtom = atom<'en' | 'zh'>('en');
export const vaultStateAtom = atom<VaultState>('unauthenticated');
export const overlayVisibleAtom = atom(false);

/**
 * Shared react-query client. `staleTime` matches the Rust cache TTL
 * (5 min); overlay has no focus concept so refetchOnWindowFocus is off
 * (spec 07 §3.5).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
