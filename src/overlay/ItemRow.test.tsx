import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { CipherSummary } from '../lib/types';
import { ItemRow } from './ItemRow';

function makeItem(overrides: Partial<CipherSummary> = {}): CipherSummary {
  return {
    id: '1',
    name: 'GitHub',
    username: 'alice',
    uris: ['https://github.com'],
    cipher_type: 1,
    favorite: false,
    folder_id: null,
    ...overrides,
  };
}

function scrollSpy() {
  return Element.prototype.scrollIntoView as unknown as ReturnType<typeof vi.fn>;
}

describe('ItemRow', () => {
  it('renders an unselected row with name and username', () => {
    scrollSpy().mockClear();
    render(<ItemRow item={makeItem()} selected={false} onSelect={() => {}} />);

    const option = screen.getByRole('option');
    expect(option).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.queryByText('↵')).not.toBeInTheDocument();
    expect(screen.queryByText('Favorite')).not.toBeInTheDocument();
    expect(scrollSpy()).not.toHaveBeenCalled();
  });

  it('marks the selected row, shows the Enter hint and scrolls it into view', () => {
    const spy = scrollSpy();
    spy.mockClear();
    render(<ItemRow item={makeItem({ favorite: true })} selected onSelect={() => {}} />);

    const option = screen.getByRole('option');
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(option.className).toContain('bg-primary-soft');
    expect(option.querySelector('.w-\\[3px\\]')).not.toBeNull();
    expect(screen.getByText('↵').tagName).toBe('KBD');
    expect(screen.getByText('Favorite')).toBeInTheDocument();
    expect(option.querySelector('svg.fill-current')).not.toBeNull();
    expect(spy).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('reports clicks with the item', () => {
    const onSelect = vi.fn();
    const item = makeItem();
    render(<ItemRow item={item} selected={false} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('option'));
    expect(onSelect).toHaveBeenCalledWith(item);
  });

  it.each([
    [1, 'Login'],
    [2, 'Secure note'],
    [3, 'Card'],
    [4, 'Identity'],
    [5, 'SSH key'],
    [9, 'Item'],
  ])('labels a type %i item without a username as %s', (cipherType, label) => {
    render(
      <ItemRow
        item={makeItem({ username: null, cipher_type: cipherType })}
        selected={false}
        onSelect={() => {}}
      />
    );
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
