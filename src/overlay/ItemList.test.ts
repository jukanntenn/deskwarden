import { describe, expect, it } from 'vitest';

import { filterItems } from './ItemList';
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
