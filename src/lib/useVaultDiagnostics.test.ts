import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { vaultDiagnose } from './settings';
import { useVaultDiagnostics } from './useVaultDiagnostics';
import type { VaultDiagnostics } from './types';

vi.mock('./settings', () => ({ vaultDiagnose: vi.fn() }));

const vaultDiagnoseMock = vi.mocked(vaultDiagnose);

const DIAGNOSIS: VaultDiagnostics = {
  cli: {
    found: true,
    path: 'C:\\Tools\\bw.exe',
    kind: 'official',
    version: '2026.11.2',
    nodeOnPath: true,
    installTools: { node: true, npm: true, winget: false, choco: false },
    searchedPaths: [],
  },
  status: null,
  statusError: null,
  server: null,
  caCert: null,
};

beforeEach(() => {
  vaultDiagnoseMock.mockReset();
});

describe('useVaultDiagnostics', () => {
  it('loads a report on mount and exposes a manual retest', async () => {
    vaultDiagnoseMock.mockResolvedValue(DIAGNOSIS);
    const { result } = renderHook(() => useVaultDiagnostics());

    await waitFor(() => expect(result.current.diagnosis).toEqual(DIAGNOSIS));
    expect(result.current.loading).toBe(false);
    expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1);

    vaultDiagnoseMock.mockResolvedValueOnce({ ...DIAGNOSIS, server: null, caCert: 'C:\\ca.crt' });
    await act(async () => {
      await result.current.retest();
    });
    expect(vaultDiagnoseMock).toHaveBeenCalledTimes(2);
    expect(result.current.diagnosis?.caCert).toBe('C:\\ca.crt');
    expect(result.current.loading).toBe(false);
  });

  it('skips the automatic run when disabled and still loads on retest', async () => {
    vaultDiagnoseMock.mockResolvedValue(DIAGNOSIS);
    const { result } = renderHook(() => useVaultDiagnostics(false));

    expect(vaultDiagnoseMock).not.toHaveBeenCalled();
    expect(result.current.diagnosis).toBeNull();
    expect(result.current.loading).toBe(false);

    await act(async () => {
      await result.current.retest();
    });
    expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1);
    expect(result.current.diagnosis).toEqual(DIAGNOSIS);
  });

  it('clears the report when a probe fails and stops loading', async () => {
    vaultDiagnoseMock.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useVaultDiagnostics());

    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.diagnosis).toBeNull();
  });
});
