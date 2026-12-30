import { describe, expect, it } from 'vitest';

import { hasEnvironmentIssue } from './environment';
import type { CliDiagnosis, ServerDiagnosis, VaultDiagnostics } from './types';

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

describe('hasEnvironmentIssue', () => {
  it('treats a missing report as healthy', () => {
    expect(hasEnvironmentIssue(null)).toBe(false);
  });

  it('reports a missing CLI as an issue', () => {
    expect(hasEnvironmentIssue(report({ cli: { ...cli, found: false } }))).toBe(true);
  });

  it('is healthy when the CLI is found and no server facts exist', () => {
    expect(hasEnvironmentIssue(report({ server: null }))).toBe(false);
  });

  it('is healthy for a reachable, trusted, in-sync server', () => {
    expect(hasEnvironmentIssue(report())).toBe(false);
    expect(hasEnvironmentIssue(report({ server: { ...server, clockSkewSeconds: null } }))).toBe(
      false
    );
    expect(hasEnvironmentIssue(report({ server: { ...server, clockSkewSeconds: 29 } }))).toBe(
      false
    );
  });

  it('is neutral while reachability or trust is unknown', () => {
    expect(hasEnvironmentIssue(report({ server: { ...server, reachable: null } }))).toBe(false);
    expect(hasEnvironmentIssue(report({ server: { ...server, tlsTrusted: null } }))).toBe(false);
  });

  it('reports an unreachable server', () => {
    expect(hasEnvironmentIssue(report({ server: { ...server, reachable: false } }))).toBe(true);
  });

  it('reports an untrusted certificate', () => {
    expect(hasEnvironmentIssue(report({ server: { ...server, tlsTrusted: false } }))).toBe(true);
  });

  it('reports clock skew at or beyond the alert threshold', () => {
    expect(hasEnvironmentIssue(report({ server: { ...server, clockSkewSeconds: 30 } }))).toBe(true);
    expect(hasEnvironmentIssue(report({ server: { ...server, clockSkewSeconds: -45 } }))).toBe(
      true
    );
  });
});
