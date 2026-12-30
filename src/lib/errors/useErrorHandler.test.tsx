import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { useErrorHandler } from './useErrorHandler';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const toastErrorMock = vi.mocked(toast.error);
const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

beforeEach(() => {
  toastErrorMock.mockReset();
  consoleErrorSpy.mockReset();
});

describe('useErrorHandler', () => {
  it('toasts a localized title and description with the suggestion appended', () => {
    const { result } = renderHook(() => useErrorHandler());
    result.current.handleError({
      code: 'VAULT_CLI_NOT_FOUND',
      message: 'bw not found',
      context: { searchedPaths: ['C:/bw.exe', 'C:/npm/bw.cmd'] },
      suggestion: 'install_cli',
    });

    expect(toastErrorMock).toHaveBeenCalledTimes(1);
    const [title, options] = toastErrorMock.mock.calls[0];
    expect(title).toBe(
      'Bitwarden CLI (bw) was not found. Install it, restart Deskwarden, and try again.'
    );
    expect(options?.description).toContain('C:/bw.exe, C:/npm/bw.cmd');
    expect(options?.description).toContain('Install the Bitwarden CLI');
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[Error]',
      expect.objectContaining({
        code: 'VAULT_CLI_NOT_FOUND',
      })
    );
  });

  it('omits the suggestion when the error has none', () => {
    const { result } = renderHook(() => useErrorHandler());
    result.current.handleError({ code: 'VAULT_LOCKED', message: 'Vault is locked' });

    expect(toastErrorMock).toHaveBeenCalledWith('Vault is locked', {
      description: 'Vault is locked',
    });
  });

  it('wraps non-structured values as an internal error', () => {
    const { result } = renderHook(() => useErrorHandler());
    result.current.handleError(new Error('unexpected'));

    expect(toastErrorMock).toHaveBeenCalledWith('An internal error occurred.', {
      description: 'unexpected',
    });
  });
});
