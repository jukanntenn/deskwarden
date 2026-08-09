import { describe, expect, it } from 'vitest';

import { cn, fuzzyIncludes } from './utils';

describe('cn', () => {
  it('merges class names', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it('respects conditional classes', () => {
    const include = false;
    expect(cn('a', include && 'b', 'c')).toBe('a c');
    const include2 = true;
    expect(cn('a', include2 && 'b', 'c')).toBe('a b c');
  });

  it('tailwind-merge dedupes conflicting tailwind classes', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
  });
});

describe('fuzzyIncludes', () => {
  it('case-insensitive substring', () => {
    expect(fuzzyIncludes('GitHub', 'git')).toBe(true);
    expect(fuzzyIncludes('GitHub', 'GIT')).toBe(true);
  });
  it('no match returns false', () => {
    expect(fuzzyIncludes('GitHub', 'zzz')).toBe(false);
  });
});
