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

  it('describes nullish values', () => {
    expect(parseError(null).message).toBe('null');
    expect(parseError(undefined).message).toBe('undefined');
  });

  it('falls back to String() for non-serializable values', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(parseError(circular).message).toBe('[object Object]');
  });
});

describe('formatError', () => {
  it('maps a known code to its i18n key', () => {
    const out = formatError({ code: 'VAULT_AUTH_FAILED', message: 'x' }, t);
    expect(out.title).toBe('vault:authFailed');
    expect(out.suggestion).toBeUndefined();
  });

  it('maps a suggestion key', () => {
    const out = formatError(
      { code: 'VAULT_CLI_NOT_FOUND', message: 'x', suggestion: 'install_cli' },
      t
    );
    expect(out.suggestion).toBe('errors:suggestion.installCli');
  });

  it('ignores unknown suggestion keys', () => {
    const out = formatError({ code: 'VAULT_LOCKED', message: 'x', suggestion: 'mystery' }, t);
    expect(out.suggestion).toBeUndefined();
  });

  it('falls back to errors:internalError for unknown codes', () => {
    const out = formatError({ code: 'UNKNOWN_CODE', message: 'x' }, t);
    expect(out.title).toBe('errors:internalError');
  });

  it('names the server and reason for an unreachable server', () => {
    // Interpolating stub: the description must carry the context values.
    const ti = ((key: string, opts?: Record<string, unknown>) =>
      opts ? key + ' ' + JSON.stringify(opts) : key) as never;
    const out = formatError(
      {
        code: 'VAULT_SERVER_UNREACHABLE',
        message: 'x',
        context: { url: 'https://vault.example.com', reason: 'timeout' },
        suggestion: 'check_server',
      },
      ti
    );
    expect(out.title).toBe('vault:serverUnreachable');
    expect(out.description).toContain('vault:serverUnreachableDetail');
    expect(out.description).toContain('https://vault.example.com');
    expect(out.description).toContain('vault:diag.server.issue.timeout');
    expect(out.suggestion).toBe('errors:suggestion.checkServer');
    // Unknown backend reasons collapse instead of leaking an arbitrary key.
    const odd = formatError(
      { code: 'VAULT_SERVER_UNREACHABLE', message: 'x', context: { url: 'u', reason: 'weird' } },
      ti
    );
    expect(odd.description).toContain('vault:diag.server.issue.unknown');
  });

  it('maps TLS, clock skew, logout-first and URL validation codes', () => {
    expect(formatError({ code: 'VAULT_SERVER_TLS_REJECTED', message: 'x' }, t).title).toBe(
      'vault:serverTlsRejected'
    );
    const ti = ((key: string, opts?: Record<string, unknown>) =>
      opts ? key + ' ' + JSON.stringify(opts) : key) as never;
    expect(
      formatError(
        { code: 'VAULT_SERVER_TLS_REJECTED', message: 'x', context: { url: 'https://v' } },
        ti
      ).description
    ).toContain('https://v');
    const skew = formatError(
      { code: 'VAULT_CLOCK_SKEW', message: 'x', context: { skewSeconds: -95 } },
      ti
    );
    expect(skew.title).toBe('vault:clockSkew');
    expect(skew.description).toContain('95');
    expect(
      formatError(
        { code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT', message: 'x', suggestion: 'logout_first' },
        t
      ).suggestion
    ).toBe('errors:suggestion.logoutFirst');
    expect(
      formatError(
        { code: 'CONFIG_INVALID_SERVER_URL', message: 'x', suggestion: 'check_server_url' },
        t
      ).title
    ).toBe('vault:invalidServerUrl');
  });

  it('explains an unconfigured profile that hit the cloud default', () => {
    const ti = ((key: string, opts?: Record<string, unknown>) =>
      opts ? key + ' ' + JSON.stringify(opts) : key) as never;
    const out = formatError(
      {
        code: 'VAULT_SERVER_UNCONFIGURED',
        message: 'No vault server configured',
        context: { url: 'https://vault.bitwarden.com' },
        suggestion: 'set_server_url',
      },
      ti
    );
    expect(out.title).toBe('vault:serverUnconfigured');
    expect(out.description).toContain('vault:serverUnconfiguredDetail');
    expect(out.description).toContain('https://vault.bitwarden.com');
    expect(out.suggestion).toBe('errors:suggestion.setServerUrl');
    const noContext = formatError({ code: 'VAULT_SERVER_UNCONFIGURED', message: 'x' }, ti);
    expect(noContext.description).toContain('""');
  });

  it('maps the hotkey error to the dedicated settings message', () => {
    const out = formatError({ code: 'CONFIG_INVALID_HOTKEY', message: 'x' }, t);
    expect(out.title).toBe('settings:hotkey.invalid');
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

  it('keeps the error message when 2FA providers are absent or nameless', () => {
    const absent = formatError({ code: 'VAULT_TWO_FACTOR_REQUIRED', message: 'msg' }, t);
    expect(absent.description).toBe('msg');
    const nameless = formatError(
      {
        code: 'VAULT_TWO_FACTOR_REQUIRED',
        message: 'msg',
        context: { providers: [{ method: 0, name: '' }] },
      },
      t
    );
    expect(nameless.description).toBe('msg');
  });

  it('appends the searched CLI paths when present', () => {
    const out = formatError(
      {
        code: 'VAULT_CLI_NOT_FOUND',
        message: 'missing',
        context: { searchedPaths: ['C:/bw.exe', 'C:/npm/bw.cmd'] },
      },
      t
    );
    expect(out.description).toBe('missing\nvault:cliNotFoundPaths');
  });

  it('leaves the description untouched for non-array searchedPaths', () => {
    const out = formatError(
      { code: 'VAULT_CLI_NOT_FOUND', message: 'missing', context: { searchedPaths: 'nope' } },
      t
    );
    expect(out.description).toBe('missing');
  });

  it('omits the server URL when an unreachable error carries no context', () => {
    const ti = ((key: string, opts?: Record<string, unknown>) =>
      opts ? key + ' ' + JSON.stringify(opts) : key) as never;
    const out = formatError({ code: 'VAULT_SERVER_UNREACHABLE', message: 'down' }, ti);
    expect(out.description).toContain('vault:serverUnreachableDetail');
    expect(out.description).toContain('""');
    expect(out.description).toContain('vault:diag.server.issue.unknown');
    expect(out.suggestion).toBeUndefined();
  });
});
