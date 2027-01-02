import enCommon from '../locales/en/common.json';
import enVault from '../locales/en/vault.json';
import enErrors from '../locales/en/errors.json';
import enSettings from '../locales/en/settings.json';

/**
 * FlattenKeys: a recursive type that produces dot-joined key strings for a
 * nested translations object, so `t('vault:twoFactorRequired')` is checked at
 * compile time and IDE-completable (spec 14 §3.3).
 */
export type FlattenKeys<T, P extends string = ''> = T extends object
  ? {
      [K in keyof T]: K extends string
        ? T[K] extends object
          ? FlattenKeys<T[K], `${P}${K}.`>
          : `${P}${K}`
        : never;
    }[keyof T]
  : never;

/**
 * The aggregate i18n resource shape, derived from the English resources (the
 * fallback language, which must have every key). Used to derive
 * [`TranslationKey`].
 */
export interface TranslationResources {
  common: typeof enCommon;
  vault: typeof enVault;
  errors: typeof enErrors;
  settings: typeof enSettings;
}

/**
 * Compile-checked translation key, including the namespace prefix (e.g.
 * `'vault:login.email'`). Useful for non-hook call sites that pass a key to
 * `i18n.t` directly (spec 14 §3.3).
 */
export type TranslationKey = {
  [NS in keyof TranslationResources]: `${string & NS}:${FlattenKeys<TranslationResources[NS]>}`;
}[keyof TranslationResources];

/** The vault cipher summary returned by `vault_list_items` (spec 07 §5.8). */
export interface CipherSummary {
  id: string;
  name: string;
  username: string | null;
  uris: string[];
  cipher_type: number;
  favorite: boolean;
  folder_id: string | null;
}

/** The three client session states (spec 07 §5.4). */
export type VaultState = 'unauthenticated' | 'locked' | 'unlocked';

export interface VaultStatus {
  state: VaultState;
  server_url: string | null;
  user_email: string | null;
}

/** 2FA provider carried by `VAULT_TWO_FACTOR_REQUIRED` (spec 08 §5.1). */
export interface TwoFactorProvider {
  method: number;
  name: string;
}

/**
 * Result of `vault_login` (spec 03 §3.5).
 *
 * A pending two-step challenge arrives as the structured
 * `VAULT_TWO_FACTOR_REQUIRED` error (spec 08 §3.3), not as a success value.
 */
export type LoginOutcome = { status: 'loggedIn' } | { status: 'twoFactorCodeSent'; method: number };

/** Install channels available on this machine (`vault_diagnose`). */
export interface InstallTools {
  node: boolean;
  npm: boolean;
  winget: boolean;
  choco: boolean;
}

/** Which `bw` Deskwarden found and how it was installed (`vault_diagnose`). */
export interface CliDiagnosis {
  found: boolean;
  path: string | null;
  kind: 'official' | 'winget' | 'choco' | 'npm' | 'scoop' | 'unknown' | null;
  version: string | null;
  nodeOnPath: boolean;
  installTools: InstallTools;
  searchedPaths: string[];
}

/** Coarse reason a server probe failed. */
export type ServerIssue = 'refused' | 'timeout' | 'dns' | 'reset' | 'tls' | 'unknown';

/** Live probe result for a candidate server URL (`vault_probe_server`). */
export interface ServerProbe {
  reachable: boolean;
  latencyMs: number;
  httpStatus: number | null;
  issue: ServerIssue | null;
  tlsTrusted: boolean | null;
  clockSkewSeconds: number | null;
}

/** Reachability / trust / clock facts about the configured server. */
export interface ServerDiagnosis {
  /** `false` = no server configured; the CLI defaults to Bitwarden cloud. */
  configured: boolean;
  url: string;
  reachable: boolean | null;
  latencyMs: number | null;
  httpStatus: number | null;
  issue: ServerIssue | null;
  tlsTrusted: boolean | null;
  clockSkewSeconds: number | null;
}

/** The `vault_diagnose` report shown on the login screen. */
export interface VaultDiagnostics {
  cli: CliDiagnosis;
  status: VaultStatus | null;
  statusError: string | null;
  server: ServerDiagnosis | null;
  caCert: string | null;
}

/** The dynamic settings layer (spec 09 §5.2). */
export interface Settings {
  theme: 'light' | 'dark' | 'system' | null;
  language: 'en' | 'zh' | null;
  hotkey: string | null;
  autofill_default_action: 'username' | 'password' | 'username_then_password' | null;
  auto_lock: 'on_app_exit' | 'on_idle' | 'never' | null;
  last_email: string | null;
  overlay_width: number | null;
  overlay_height: number | null;
}

export type AutofillAction = 'username' | 'password' | 'username_then_password';
