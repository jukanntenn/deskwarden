import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OverlayStatus } from './OverlayStatus';

describe('OverlayStatus', () => {
  it('shows the total item count when not filtering', () => {
    render(<OverlayStatus total={4} shown={4} filtering={false} />);
    expect(screen.getByText('4 items')).toBeInTheDocument();
    expect(screen.queryByText(/of/)).not.toBeInTheDocument();
  });

  it('uses the singular form for one item', () => {
    render(<OverlayStatus total={1} shown={1} filtering={false} />);
    expect(screen.getByText('1 item')).toBeInTheDocument();
  });

  it('shows the shown-of-total summary while filtering', () => {
    render(<OverlayStatus total={4} shown={2} filtering />);
    expect(screen.getByText('2 of 4')).toBeInTheDocument();
  });

  it('lists the keyboard hints', () => {
    render(<OverlayStatus total={4} shown={4} filtering={false} />);
    expect(screen.getByText('↑↓').tagName).toBe('KBD');
    expect(screen.getByText('Navigate')).toHaveClass('sr-only');
    expect(screen.getByText('Fill')).toBeInTheDocument();
    expect(screen.getByText('User + pass')).toBeInTheDocument();
    expect(screen.getByText('Close')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+↵').tagName).toBe('KBD');
  });
});
