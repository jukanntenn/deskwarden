import { invoke } from '@tauri-apps/api/core';

import type {
  Settings,
  VaultStatus,
  CipherSummary,
  LoginOutcome,
  VaultDiagnostics,
  ServerProbe,
} from './types';

/** Read all dynamic settings from the store (spec 09 §5.4). */
export async function settingsGet(): Promise<Settings> {
  return invoke<Settings>('settings_get');
}

/** Apply a partial settings patch (spec 09 §5.4). */
export async function settingsUpdate(patch: Partial<Settings>): Promise<void> {
  return invoke('settings_update', { patch });
}

/** Reload the TOML config from disk. */
export async function configReload(): Promise<void> {
  return invoke('config_reload');
}

/** Vault commands (spec 03 §5.4, 07 §5.5). */
export async function vaultStatus(): Promise<VaultStatus> {
  return invoke<VaultStatus>('vault_status');
}
/**
 * Log in, optionally answering a two-step challenge.
 *
 * `method` selects the provider (0 = Authenticator/TOTP, 1 = Email, 2 = Duo,
 * 3 = YubiKey) and `code` carries the code the user produced. A pending
 * challenge is rejected with the structured `VAULT_TWO_FACTOR_REQUIRED`
 * error (spec 03 §3.5, 08 §3.3).
 */
export async function vaultLogin(
  email: string,
  password: string,
  method?: number,
  code?: string
): Promise<LoginOutcome> {
  return invoke<LoginOutcome>('vault_login', {
    email,
    password,
    method: method ?? null,
    code: code ?? null,
  });
}
export async function vaultUnlock(password: string): Promise<void> {
  return invoke('vault_unlock', { password });
}
export async function vaultLock(): Promise<void> {
  return invoke('vault_lock');
}
export async function vaultLogout(): Promise<void> {
  return invoke('vault_logout');
}
export async function vaultSync(): Promise<void> {
  return invoke('vault_sync');
}
export async function vaultListItems(): Promise<CipherSummary[]> {
  return invoke<CipherSummary[]>('vault_list_items');
}
/** Environment report: which bw, which server, reachable/trusted/in sync. */
export async function vaultDiagnose(): Promise<VaultDiagnostics> {
  return invoke<VaultDiagnostics>('vault_diagnose');
}
/**
 * Point the CLI profile at a server (`bw config server <url>`) and return
 * the resulting status. Refused with `VAULT_SERVER_CHANGE_NEEDS_LOGOUT`
 * while an account is still logged in.
 */
export async function vaultSetServer(url: string): Promise<VaultStatus> {
  return invoke<VaultStatus>('vault_set_server', { url });
}
/**
 * Probe a candidate server address (`GET <url>/api/config`, no credentials)
 * without saving it — powers the live reachability check in the server picker.
 */
export async function vaultProbeServer(url: string): Promise<ServerProbe> {
  return invoke<ServerProbe>('vault_probe_server', { url });
}

/** Overlay commands (spec 05 §5.4). */
export async function overlaySummon(): Promise<void> {
  return invoke('overlay_summon');
}
export async function overlayHide(): Promise<void> {
  return invoke('overlay_hide');
}

/**
 * Autofill: sends only `item_id` + `action` — the password is resolved in
 * Rust and never returned to the WebView (spec 06 §5.4).
 */
export async function autofillInject(
  itemId: string,
  action: 'username' | 'password' | 'username_then_password'
): Promise<void> {
  return invoke('autofill_inject', { itemId, action });
}

/** Update info returned by `updater_check` (spec 12 §5.3). */
export interface UpdateInfo {
  version: string;
  current_version: string;
  body: string;
  date: string | null;
}

/** Updater commands (spec 12 §5.3). */
export async function updaterCheck(): Promise<UpdateInfo | null> {
  return invoke<UpdateInfo | null>('updater_check');
}
export async function updaterInstall(): Promise<void> {
  return invoke('updater_install');
}
export async function updaterRelaunch(): Promise<void> {
  return invoke('updater_relaunch');
}

/** Get the app version (used by About dialog). */
export async function getAppVersion(): Promise<string> {
  return invoke<string>('app_version');
}
