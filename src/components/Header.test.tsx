import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { VaultState } from '../lib/types';

const { setTheme } = vi.hoisted(() => ({ setTheme: vi.fn() }));

vi.mock('../lib/theme-provider', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme }),
}));

import { Header } from './Header';

function renderHeader(props: Partial<Parameters<typeof Header>[0]> = {}) {
  return render(
    <Header currentLanguage="en" onLanguageChange={() => {}} vaultState="unlocked" {...props} />
  );
}

describe('Header', () => {
  it('renders the brand lockup', () => {
    renderHeader();
    expect(screen.getByRole('heading', { name: 'Deskwarden' })).toBeInTheDocument();
    expect(screen.getByText('Bitwarden quick-fill')).toBeInTheDocument();
    expect(document.querySelector('img')).not.toBeNull();
  });

  it.each([
    ['unauthenticated', 'Signed out'],
    ['locked', 'Locked'],
    ['unlocked', 'Unlocked'],
  ] as [VaultState, string][])('shows the %s vault status pill', (vaultState, label) => {
    renderHeader({ vaultState });
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('omits the status pill when no vault state is provided', () => {
    renderHeader({ vaultState: undefined });
    expect(screen.queryByText('Unlocked')).not.toBeInTheDocument();
    expect(screen.queryByText('Locked')).not.toBeInTheDocument();
  });

  it('lists theme choices with icons and persists the selection', async () => {
    const user = userEvent.setup();
    setTheme.mockReset();
    setTheme.mockResolvedValue(undefined);
    renderHeader();

    const trigger = screen.getByRole('combobox', { name: 'Color theme' });
    expect(trigger).toHaveTextContent('Light');
    await user.click(trigger);

    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Light', 'Dark', 'System']);
    for (const option of options) {
      expect(option.querySelector('svg')).not.toBeNull();
    }

    await user.click(screen.getByRole('option', { name: 'Dark' }));
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('offers both languages and reports language changes', async () => {
    const user = userEvent.setup();
    const onLanguageChange = vi.fn();
    renderHeader({ onLanguageChange, currentLanguage: 'en' });

    const trigger = screen.getByRole('combobox', { name: 'Language' });
    expect(trigger).toHaveTextContent('English');
    await user.click(trigger);
    await screen.findByRole('option', { name: '中文' });
    await user.click(screen.getByRole('option', { name: '中文' }));
    expect(onLanguageChange).toHaveBeenCalledWith('zh');
  });
});
