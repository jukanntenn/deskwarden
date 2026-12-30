import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FillingProgress } from './FillingProgress';

afterEach(() => {
  vi.useRealTimers();
});

describe('FillingProgress', () => {
  it('shows progress text and eases the bar toward 95%', () => {
    vi.useFakeTimers();
    render(<FillingProgress />);

    expect(screen.getByRole('status')).toHaveTextContent('Filling password…');
    expect(screen.getByText('Fetching your password from Bitwarden…')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Filling password…' });
    expect(bar).toHaveAttribute('aria-valuenow', '0');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(bar).toHaveAttribute('aria-valuenow', '20');

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(bar).toHaveAttribute('aria-valuenow', '95');
  });

  it('clears its interval on unmount', () => {
    vi.useFakeTimers();
    const { unmount } = render(<FillingProgress />);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
