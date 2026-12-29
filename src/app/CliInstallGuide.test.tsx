import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { CliInstallGuide } from './CliInstallGuide';

const writeText = vi.fn(async () => undefined);

describe('CliInstallGuide', () => {
  beforeAll(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  it('shows the npm command first on a machine with Node and copies it', async () => {
    render(
      <CliInstallGuide
        tools={{ node: true, npm: true, winget: true, choco: false }}
        searchedPaths={['C:\\WinGet\\Links\\bw.exe']}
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
});
