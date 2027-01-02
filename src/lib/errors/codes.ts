import type { TFunction } from 'i18next';

import type { ParsedError } from './schema';

import type { ServerIssue } from '../types';

/** Reason categories the backend reports, mapped to their i18n keys. */
const SERVER_REASON_KEYS: Record<ServerIssue, string> = {
  refused: 'vault:diag.server.issue.refused',
  timeout: 'vault:diag.server.issue.timeout',
  dns: 'vault:diag.server.issue.dns',
  reset: 'vault:diag.server.issue.reset',
  tls: 'vault:diag.server.issue.tls',
  unknown: 'vault:diag.server.issue.unknown',
};

/** Collapse any backend reason string into a known category. */
export function serverReason(reason: unknown): ServerIssue {
  return typeof reason === 'string' && reason in SERVER_REASON_KEYS
    ? (reason as ServerIssue)
    : 'unknown';
}

/** Maps an AppError code to a localized i18n key (spec 08 §5.1). */
const ERROR_I18N_MAP: Record<string, string> = {
  VAULT_NOT_LOGGED_IN: 'vault:notLoggedIn',
  VAULT_LOCKED: 'vault:locked',
  VAULT_SESSION_INVALID: 'vault:sessionInvalid',
  VAULT_TWO_FACTOR_REQUIRED: 'vault:twoFactorRequired',
  VAULT_TWO_FACTOR_INVALID: 'vault:twoFactorInvalid',
  VAULT_TWO_FACTOR_METHOD_UNAVAILABLE: 'vault:twoFactorMethodUnavailable',
  VAULT_AUTH_FAILED: 'vault:authFailed',
  VAULT_SERVER_UNCONFIGURED: 'vault:serverUnconfigured',
  VAULT_SERVER_UNREACHABLE: 'vault:serverUnreachable',
  VAULT_SERVER_TLS_REJECTED: 'vault:serverTlsRejected',
  VAULT_CLOCK_SKEW: 'vault:clockSkew',
  VAULT_SERVER_CHANGE_NEEDS_LOGOUT: 'vault:serverChangeNeedsLogout',
  VAULT_CLI_NOT_FOUND: 'vault:cliNotFound',
  VAULT_CLI_ERROR: 'vault:cliError',
  VAULT_SYNC_FAILED: 'vault:syncFailed',
  VAULT_ITEM_NOT_FOUND: 'vault:itemNotFound',
  VAULT_LIST_FAILED: 'vault:listFailed',
  AUTOFILL_INJECTION_BLOCKED: 'vault:autofill.injectionBlocked',
  AUTOFILL_NO_USERNAME: 'vault:autofill.noUsername',
  AUTOFILL_NO_PASSWORD: 'vault:autofill.noPassword',
  AUTOFILL_TARGET_FOCUS_LOST: 'vault:autofill.targetFocusLost',
  CONFIG_INVALID_HOTKEY: 'settings:hotkey.invalid',
  CONFIG_INVALID_SERVER_URL: 'vault:invalidServerUrl',
  CONFIG_SAVE_FAILED: 'settings:saveFailed',
  CONFIG_MIGRATION_FAILED: 'errors:internalError',
  IO_ERROR: 'errors:ioError',
  INTERNAL_ERROR: 'errors:internalError',
};

/** Maps a suggestion key to a localized i18n key (spec 08 §5.1). */
const SUGGESTION_I18N_MAP: Record<string, string> = {
  go_login: 'errors:suggestion.goLogin',
  go_unlock: 'errors:suggestion.goUnlock',
  retry_totp: 'errors:suggestion.retryTotp',
  choose_two_factor_method: 'errors:suggestion.chooseTwoFactorMethod',
  check_credentials: 'errors:suggestion.checkCredentials',
  set_server_url: 'errors:suggestion.setServerUrl',
  check_server: 'errors:suggestion.checkServer',
  trust_server_cert: 'errors:suggestion.trustServerCert',
  sync_clock: 'errors:suggestion.syncClock',
  logout_first: 'errors:suggestion.logoutFirst',
  check_server_url: 'errors:suggestion.checkServerUrl',
  install_cli: 'errors:suggestion.installCli',
  check_bw_status: 'errors:suggestion.checkBwStatus',
  retry_later: 'errors:suggestion.retryLater',
  run_as_admin: 'errors:suggestion.runAsAdmin',
  retry: 'errors:suggestion.retry',
  report_issue: 'errors:suggestion.reportIssue',
};

/** Format a parsed error into localized title/description/suggestion. */
export function formatError(
  e: ParsedError,
  t: TFunction
): { title: string; description: string; suggestion?: string } {
  const key = ERROR_I18N_MAP[e.code] ?? 'errors:internalError';
  const title = t(key);
  // For 2FA, surface the providers' display names from context if present.
  let description = e.message;
  if (e.code === 'VAULT_TWO_FACTOR_REQUIRED' && Array.isArray(e.context?.providers)) {
    const names = (e.context!.providers as Array<{ name: string }>).map((p) => p.name).join(', ');
    description = names || description;
  }
  if (e.code === 'VAULT_SERVER_UNCONFIGURED') {
    description = `${e.message}\n${t('vault:serverUnconfiguredDetail', {
      url: e.context?.url ?? '',
    })}`;
  }
  if (e.code === 'VAULT_SERVER_UNREACHABLE') {
    description = `${description}\n${t('vault:serverUnreachableDetail', {
      url: e.context?.url ?? '',
      reason: t(SERVER_REASON_KEYS[serverReason(e.context?.reason)]),
    })}`;
  }
  if (e.code === 'VAULT_SERVER_TLS_REJECTED' && e.context?.url) {
    description = `${description}\n${t('vault:serverTlsRejectedDetail', { url: e.context.url })}`;
  }
  if (e.code === 'VAULT_CLOCK_SKEW' && typeof e.context?.skewSeconds === 'number') {
    description = `${description}\n${t('vault:clockSkewDetail', {
      seconds: Math.abs(e.context.skewSeconds as number),
    })}`;
  }
  if (e.code === 'VAULT_CLI_NOT_FOUND' && Array.isArray(e.context?.searchedPaths)) {
    const paths = (e.context!.searchedPaths as string[]).join(', ');
    description = `${description}\n${t('vault:cliNotFoundPaths', { paths })}`;
  }
  const suggestionKey = e.suggestion ? SUGGESTION_I18N_MAP[e.suggestion] : undefined;
  const suggestion = suggestionKey ? t(suggestionKey) : undefined;
  return { title, description, suggestion };
}
