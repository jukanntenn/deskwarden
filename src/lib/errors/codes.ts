import type { TFunction } from 'i18next';

import type { ParsedError } from './schema';

/** Maps an AppError code to a localized i18n key (spec 08 §5.1). */
const ERROR_I18N_MAP: Record<string, string> = {
  VAULT_NOT_LOGGED_IN: 'vault:notLoggedIn',
  VAULT_LOCKED: 'vault:locked',
  VAULT_SESSION_INVALID: 'vault:sessionInvalid',
  VAULT_TWO_FACTOR_REQUIRED: 'vault:twoFactorRequired',
  VAULT_TWO_FACTOR_INVALID: 'vault:twoFactorInvalid',
  VAULT_TWO_FACTOR_METHOD_UNAVAILABLE: 'vault:twoFactorMethodUnavailable',
  VAULT_AUTH_FAILED: 'vault:authFailed',
  VAULT_CLI_NOT_FOUND: 'vault:cliNotFound',
  VAULT_CLI_ERROR: 'vault:cliError',
  VAULT_SYNC_FAILED: 'vault:syncFailed',
  VAULT_ITEM_NOT_FOUND: 'vault:itemNotFound',
  VAULT_LIST_FAILED: 'vault:listFailed',
  AUTOFILL_INJECTION_BLOCKED: 'vault:autofill.injectionBlocked',
  AUTOFILL_NO_USERNAME: 'vault:autofill.noUsername',
  AUTOFILL_NO_PASSWORD: 'vault:autofill.noPassword',
  AUTOFILL_TARGET_FOCUS_LOST: 'vault:autofill.targetFocusLost',
  CONFIG_INVALID_HOTKEY: 'settings:hotkey.label',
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
  if (e.code === 'VAULT_CLI_NOT_FOUND' && Array.isArray(e.context?.searchedPaths)) {
    const paths = (e.context!.searchedPaths as string[]).join(', ');
    description = `${description}\n${t('vault:cliNotFoundPaths', { paths })}`;
  }
  const suggestionKey = e.suggestion ? SUGGESTION_I18N_MAP[e.suggestion] : undefined;
  const suggestion = suggestionKey ? t(suggestionKey) : undefined;
  return { title, description, suggestion };
}
