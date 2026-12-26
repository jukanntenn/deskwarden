import { describe, expect, it } from 'vitest';

import { clampSelection, filterItems, itemAtSelection } from './ItemList';
import type { CipherSummary } from '../lib/types';

const items: CipherSummary[] = [
  {
    id: '1',
    name: 'GitHub',
    username: 'alice',
    uris: ['https://github.com'],
    cipher_type: 1,
    favorite: false,
    folder_id: null,
  },
  {
    id: '2',
    name: 'Gmail',
    username: 'me@gmail.com',
    uris: ['https://mail.google.com'],
    cipher_type: 1,
    favorite: true,
    folder_id: null,
  },
  {
    id: '3',
    name: 'Bank Note',
    username: null,
    uris: [],
    cipher_type: 2,
    favorite: false,
    folder_id: null,
  },
];

describe('filterItems', () => {
  it('returns all items when query is empty', () => {
    expect(filterItems(items, '')).toHaveLength(3);
  });

  it('matches by name (case-insensitive)', () => {
    const r = filterItems(items, 'git');
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('1');
  });

  it('matches by username', () => {
    const r = filterItems(items, 'alice');
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('1');
  });

  it('matches by uri', () => {
    const r = filterItems(items, 'google');
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('2');
  });

  it('returns empty array when nothing matches', () => {
    expect(filterItems(items, 'zzz')).toHaveLength(0);
  });

  it('trims whitespace in query', () => {
    expect(filterItems(items, '  git  ')).toHaveLength(1);
  });
});

describe('clampSelection', () => {
  it('keeps the index inside the list', () => {
    expect(clampSelection(0, 3)).toBe(0);
    expect(clampSelection(2, 3)).toBe(2);
  });

  it('clamps out-of-range indices', () => {
    expect(clampSelection(9, 3)).toBe(2);
    expect(clampSelection(-4, 3)).toBe(0);
  });

  it('collapses to 0 for an empty list', () => {
    expect(clampSelection(3, 0)).toBe(0);
  });
});

describe('itemAtSelection', () => {
  it('resolves against the filtered list, not the raw cache list', () => {
    // Regression: the keyboard index is relative to the list on screen. With
    // a query active, index 0 must resolve to the first *matching* cipher —
    // resolving it against the raw cache list filled a different item than
    // the one the user saw highlighted.
    const r = itemAtSelection(items, 'google', 0);
    expect(r?.id).toBe('2');
    expect(r?.name).toBe('Gmail');
  });

  it('resolves the first item for an empty query', () => {
    expect(itemAtSelection(items, '', 0)?.id).toBe('1');
  });

  it('follows the filter for later indices', () => {
    const r = itemAtSelection(items, 'a', 2);
    expect(r?.id).toBe('3');
  });

  it('returns undefined when nothing matches', () => {
    expect(itemAtSelection(items, 'zzz', 0)).toBeUndefined();
  });
});
