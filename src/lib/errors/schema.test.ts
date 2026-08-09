import { describe, expect, it } from 'vitest';

import { parseError } from './schema';
import { formatError } from './codes';

const t = ((key: string) => key) as never; // minimal TFunction for tests

describe('parseError', () => {
  it('parses a well-formed AppError payload', () => {
    const parsed = parseError({
      code: 'VAULT_LOCKED',
      message: 'Vault is locked',
      suggestion: 'go_unlock',
    });
    expect(parsed.code).toBe('VAULT_LOCKED');
    expect(parsed.suggestion).toBe('go_unlock');
  });

  it('accepts a null context (Rust serializes it for context-less variants)', () => {
    const parsed = parseError({
      code: 'VAULT_AUTH_FAILED',
      message: 'Authentication failed',
      context: null,
    });
    expect(parsed.code).toBe('VAULT_AUTH_FAILED');
    expect(parsed.context).toBeNull();
  });

  it('falls back to INTERNAL_ERROR on non-conforming input', () => {
    const parsed = parseError(new Error('boom'));
    expect(parsed.code).toBe('INTERNAL_ERROR');
    expect(parsed.message).toBe('boom');
  });

  it('stringifies plain objects instead of [object Object]', () => {
    const parsed = parseError({ code: 42 });
    expect(parsed.code).toBe('INTERNAL_ERROR');
    expect(parsed.message).toBe('{"code":42}');
    expect(parsed.message).not.toBe('[object Object]');
  });

  it('handles string errors', () => {
    const parsed = parseError('something broke');
    expect(parsed.code).toBe('INTERNAL_ERROR');
    expect(parsed.message).toBe('something broke');
  });
});

describe('formatError', () => {
  it('maps a known code to its i18n key', () => {
    const out = formatError({ code: 'VAULT_AUTH_FAILED', message: 'x' }, t);
    expect(out.title).toBe('vault:authFailed');
  });

  it('maps a suggestion key', () => {
    const out = formatError(
      { code: 'VAULT_CLI_NOT_FOUND', message: 'x', suggestion: 'install_cli' },
      t
    );
    expect(out.suggestion).toBe('errors:suggestion.installCli');
  });

  it('falls back to errors:internalError for unknown codes', () => {
    const out = formatError({ code: 'UNKNOWN_CODE', message: 'x' }, t);
    expect(out.title).toBe('errors:internalError');
  });

  it('surfaces 2FA provider names from context', () => {
    const out = formatError(
      {
        code: 'VAULT_TWO_FACTOR_REQUIRED',
        message: 'x',
        context: { providers: [{ method: 0, name: 'Authenticator' }] },
      },
      t
    );
    expect(out.description).toBe('Authenticator');
  });
});
