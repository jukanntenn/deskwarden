import { QueryClient } from '@tanstack/react-query';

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
