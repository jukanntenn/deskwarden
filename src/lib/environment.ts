import type { VaultDiagnostics } from './types';

/** A skew beyond one TOTP period gets flagged; smaller values are in sync. */
const SKEW_ALERT_SECONDS = 30;

/**
 * True when the diagnostics report exposes an actionable problem: a missing
 * Bitwarden CLI, an unreachable/untrusted server, or a clock skew large
 * enough to break TOTP. A `null` report (not yet probed) is never an issue.
 */
export function hasEnvironmentIssue(diagnosis: VaultDiagnostics | null): boolean {
  if (!diagnosis) return false;
  if (!diagnosis.cli.found) return true;
  const server = diagnosis.server;
  if (!server) return false;
  return (
    server.reachable === false ||
    server.tlsTrusted === false ||
    Math.abs(server.clockSkewSeconds ?? 0) >= SKEW_ALERT_SECONDS
  );
}
