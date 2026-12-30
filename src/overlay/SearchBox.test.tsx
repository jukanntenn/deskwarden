import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SearchBox } from './SearchBox';

function setup(props: Partial<Parameters<typeof SearchBox>[0]> = {}) {
  const onChange = vi.fn();
  const onEscape = vi.fn();
  const view = render(<SearchBox value="" onChange={onChange} onEscape={onEscape} {...props} />);
  return { onChange, onEscape, view };
}

describe('SearchBox', () => {
  it('autofocuses, shows the Esc hint and hides the clear button when empty', () => {
    setup();
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
    expect(screen.getByText('Esc').tagName).toBe('KBD');
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  it('reports typed values and ignores unrelated keys', () => {
    const { onChange, onEscape } = setup();
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });

    fireEvent.change(input, { target: { value: 'git' } });
    expect(onChange).toHaveBeenCalledWith('git');

    fireEvent.keyDown(input, { key: 'a' });
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('shows a clear button for a value, clears it and refocuses the input', () => {
    const { onChange } = setup({ value: 'git' });
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });
    expect(screen.queryByText('Esc')).not.toBeInTheDocument();

    const clear = screen.getByRole('button', { name: 'Clear search' });
    clear.focus();
    fireEvent.click(clear);

    expect(onChange).toHaveBeenCalledWith('');
    expect(input).toHaveFocus();
  });

  it('handles Escape itself without letting it bubble to the window', () => {
    const { onEscape } = setup();
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });
    const windowListener = vi.fn();
    window.addEventListener('keydown', windowListener);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(input, event);

    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(windowListener).not.toHaveBeenCalled();
    window.removeEventListener('keydown', windowListener);
  });

  it('leaves Escape and Enter to an active IME composition', () => {
    const { onEscape } = setup();
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });

    fireEvent.keyDown(input, { key: 'Process' });
    const composing = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composing, 'isComposing', { value: true });
    fireEvent(input, composing);

    expect(onEscape).not.toHaveBeenCalled();
  });

  it('re-focuses when the overlay is summoned again', () => {
    const { view } = setup({ focusSignal: 0 });
    const input = screen.getByRole('textbox', { name: 'Search your vault…' });
    expect(input).toHaveFocus();

    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    expect(input).not.toHaveFocus();

    view.rerender(<SearchBox value="" onChange={() => {}} onEscape={() => {}} focusSignal={1} />);
    expect(input).toHaveFocus();
    elsewhere.remove();
  });
});
