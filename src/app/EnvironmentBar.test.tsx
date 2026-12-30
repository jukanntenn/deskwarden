import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EnvironmentBar } from './EnvironmentBar';
import type { CliDiagnosis, ServerDiagnosis, VaultDiagnostics } from '../lib/types';

const cli: CliDiagnosis = {
  found: true,
  path: 'C://Tools//bw.exe',
  kind: 'official',
  version: '2026.11.2',
  nodeOnPath: true,
  installTools: { node: true, npm: true, winget: false, choco: false },
  searchedPaths: [],
};

const server: ServerDiagnosis = {
  configured: true,
  url: 'https://vault.example.com',
  reachable: true,
  latencyMs: 42,
  httpStatus: 200,
  issue: null,
  tlsTrusted: true,
  clockSkewSeconds: 0,
};

function report(overrides: Partial<VaultDiagnostics> = {}): VaultDiagnostics {
  return { cli, status: null, statusError: null, server, caCert: null, ...overrides };
}

describe('EnvironmentBar', () => {
  it('opens the diagnostics dialog from the pill', () => {
    const onOpen = vi.fn();
    render(<EnvironmentBar diagnosis={report()} loading={false} onOpen={onOpen} />);

    const button = screen.getByRole('button', { name: 'Environment check' });
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows a muted dot and spinner before the report arrives', () => {
    const { container } = render(
      <EnvironmentBar diagnosis={null} loading={true} onOpen={vi.fn()} />
    );
    expect(container.querySelector('.bg-muted-foreground')).not.toBeNull();
    expect(container.querySelector('.animate-spin')).not.toBeNull();
  });

  it('shows a healthy dot when the environment is fine', () => {
    const { container } = render(
      <EnvironmentBar diagnosis={report()} loading={false} onOpen={vi.fn()} />
    );
    expect(container.querySelector('.bg-success')).not.toBeNull();
    expect(container.querySelector('.animate-spin')).toBeNull();
  });

  it('shows a warning dot when the environment has an issue', () => {
    const { container } = render(
      <EnvironmentBar
        diagnosis={report({ cli: { ...cli, found: false } })}
        loading={false}
        onOpen={vi.fn()}
      />
    );
    expect(container.querySelector('.bg-destructive')).not.toBeNull();
  });
});
