import { describe, expect, it } from 'vitest';

import { queryClient } from './state';

describe('queryClient', () => {
  it('matches the Rust cache TTL and disables focus refetch', () => {
    const defaults = queryClient.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(5 * 60 * 1000);
    expect(defaults?.refetchOnWindowFocus).toBe(false);
    expect(defaults?.retry).toBe(1);
  });
});
