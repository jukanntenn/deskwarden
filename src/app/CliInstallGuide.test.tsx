import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { CliInstallGuide } from './CliInstallGuide';

const writeText = vi.fn(async (_text: string) => undefined);

describe('CliInstallGuide', () => {
  beforeAll(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
  });

  it('shows the npm command first on a machine with Node and copies it', async () => {
    render(
      <CliInstallGuide
        tools={{ node: true, npm: true, winget: true, choco: false }}
        searchedPaths={['C://WinGet//Links//bw.exe']}
      />
    );
    const codes = screen.getAllByText(
      /npm install -g @bitwarden\/cli|winget install Bitwarden.CLI/
    );
    expect(codes[0].textContent).toBe('npm install -g @bitwarden/cli');
    expect(screen.getAllByText('vault:install.recommended')).toHaveLength(1);
    // The winget note about elevated terminals must be there: it is the
    // failure the user is most likely to hit.
    expect(screen.getByText('vault:install.wingetNote')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('vault:install.copy')[0]);
    expect(writeText).toHaveBeenCalledWith('npm install -g @bitwarden/cli');
    expect(await screen.findByText('vault:install.copied')).toBeInTheDocument();
  });

  it('warns that the npm build needs node when node is absent', () => {
    render(
      <CliInstallGuide
        tools={{ node: false, npm: true, winget: false, choco: false }}
        searchedPaths={[]}
        kind="npm"
        nodeOnPath={false}
      />
    );
    expect(screen.getByText('vault:diag.cli.nodeMissing')).toBeInTheDocument();
    expect(screen.getByText('vault:install.nodeMissing')).toBeInTheDocument();
  });

  it('does not flag the npm note when nodeOnPath is unknown', () => {
    render(
      <CliInstallGuide
        tools={{ node: true, npm: true, winget: false, choco: false }}
        searchedPaths={[]}
        kind="npm"
      />
    );
    expect(screen.queryByText('vault:diag.cli.nodeMissing')).not.toBeInTheDocument();
  });

  it('still flashes "copied" when clipboard access is denied', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(
      <CliInstallGuide
        tools={{ node: false, npm: false, winget: true, choco: false }}
        searchedPaths={[]}
      />
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'vault:install.copy' })[0]);
    expect(await screen.findByText('vault:install.copied')).toBeInTheDocument();
    expect(screen.getByText('vault:install.copied').tagName).toBe('BUTTON');
  });

  it('resets the copied label after the flash and keeps a newer copy highlighted', async () => {
    vi.useFakeTimers();
    render(
      <CliInstallGuide
        tools={{ node: true, npm: true, winget: true, choco: false }}
        searchedPaths={[]}
      />
    );
    const buttons = screen.getAllByRole('button', { name: 'vault:install.copy' });

    // First copy flashes on the npm button.
    await act(async () => {
      fireEvent.click(buttons[0]);
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'vault:install.copied' })).toBe(buttons[0]);

    // Copying another command moves the label; the earlier timer must not clear it.
    await act(async () => {
      fireEvent.click(buttons[1]);
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'vault:install.copied' })).toBe(buttons[1]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByRole('button', { name: 'vault:install.copied' })).not.toBeInTheDocument();

    // A fresh copy flashes again and clears after its own timeout.
    await act(async () => {
      fireEvent.click(buttons[0]);
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'vault:install.copied' })).toBe(buttons[0]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByRole('button', { name: 'vault:install.copied' })).not.toBeInTheDocument();
  });

  it('handles unknown tools and exposes the retest action when provided', () => {
    const onRetest = vi.fn();
    render(<CliInstallGuide tools={null} searchedPaths={[]} onRetest={onRetest} />);
    // Without any detected tooling the manual download is recommended.
    expect(screen.getAllByText('vault:install.recommended')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent(
      'https://github.com/bitwarden/clients/releases'
    );
    fireEvent.click(screen.getByRole('button', { name: 'vault:install.retest' }));
    expect(onRetest).toHaveBeenCalledTimes(1);
  });

  it('hides the retest button without a handler and lists searched paths', () => {
    render(
      <CliInstallGuide
        tools={{ node: false, npm: false, winget: false, choco: false }}
        searchedPaths={['C://Program Files\\Bitwarden\\bw.exe']}
      />
    );
    expect(screen.queryByRole('button', { name: 'vault:install.retest' })).not.toBeInTheDocument();
    expect(screen.getByText('vault:diag.cli.searched')).toBeInTheDocument();
  });
});
