/**
 * Vault server helpers shared by the login screen's server picker.
 *
 * Bitwarden runs hosted clouds in two regions and self-hosted servers
 * (Vaultwarden, private Bitwarden) everywhere else. The CLI stores a single
 * base URL, so these helpers map between a URL and the preset the picker
 * highlights.
 */

/** Bitwarden cloud (US) — also the CLI's fallback when nothing is configured. */
export const CLOUD_US_URL = 'https://vault.bitwarden.com';

/** Bitwarden cloud (EU). */
export const CLOUD_EU_URL = 'https://vault.bitwarden.eu';

import type { ServerDiagnosis } from './types';

export type ServerPresetKey = 'us' | 'eu' | 'self';

/**
 * The preset a status corresponds to. An unconfigured profile is effectively
 * on the US cloud (the CLI's default), so that is the highlighted preset.
 */
export function presetFor(url: string | null | undefined, configured: boolean): ServerPresetKey {
  if (!configured || !url) return 'us';
  const normalized = url.trim().replace(/\/+$/, '').toLowerCase();
  if (normalized === CLOUD_EU_URL) return 'eu';
  if (normalized === CLOUD_US_URL) return 'us';
  return 'self';
}

/**
 * The value the self-hosted field starts with: the current URL only when the
 * saved server is already a custom address (cloud presets clear the field).
 */
export function initialServerUrl(server: ServerDiagnosis | null): string {
  if (!server || !server.configured) return '';
  return presetFor(server.url, true) === 'self' ? server.url : '';
}

/** Host (with optional port) of a server URL; the raw value if unparsable. */
export function serverHost(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Cheap shape check used to decide when to start the live probe while the
 * user types. The backend normalizes and validates authoritatively on save.
 */
export function looksLikeServerUrl(raw: string): boolean {
  return /^https?:\/\/[^\s/?#]\S*$/i.test(raw.trim());
}
