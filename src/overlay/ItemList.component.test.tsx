import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { CipherSummary } from '../lib/types';
import { ItemList } from './ItemList';

const ITEMS: CipherSummary[] = [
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
];

function renderList(props: Partial<Parameters<typeof ItemList>[0]> = {}) {
  return render(
    <ItemList items={ITEMS} query="" selectedIndex={0} onSelect={() => {}} {...props} />
  );
}

describe('ItemList states', () => {
  it('shows a loading skeleton instead of the list', () => {
    renderList({ loading: true });
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('shows the empty-vault state when there are no items and no error', () => {
    renderList({ items: [] });
    expect(screen.getByText('Your vault is empty')).toBeInTheDocument();
    expect(
      screen.getByText('Add logins in Bitwarden, then sync to see them here.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('shows a load failure without a retry button when none is provided', () => {
    renderList({ items: [], error: true });
    expect(screen.getByText("Couldn't load your vault")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('offers a retry action when loading failed and a handler is provided', () => {
    const onRetry = vi.fn();
    renderList({ items: [], error: true, onRetry });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a no-results state with the trimmed query', () => {
    renderList({ query: '  zzz  ' });
    expect(screen.getByText('No matching items')).toBeInTheDocument();
    expect(
      screen.getByText('Nothing matches “zzz”. Try a name, username, or website.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('ItemList rows', () => {
  it('renders the filtered items and marks the selected one', () => {
    const onSelect = vi.fn();
    renderList({ selectedIndex: 1, onSelect });

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('aria-selected', 'false');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(options[0]);
    expect(onSelect).toHaveBeenCalledWith(ITEMS[0]);
  });

  it('filters the rendered rows by the query', () => {
    renderList({ query: 'gmail' });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByText('Gmail')).toBeInTheDocument();
    expect(screen.queryByText('GitHub')).not.toBeInTheDocument();
  });
});
