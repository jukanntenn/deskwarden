import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { parseError } from '../lib/errors/schema';
import { vaultLogout, vaultSetServer } from '../lib/settings';
import type { ServerDiagnosis, VaultDiagnostics } from '../lib/types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { CliInstallGuide } from './CliInstallGuide';

/** The official cloud base URL; "Use Bitwarden cloud" writes it explicitly. */
const CLOUD_URL = 'https://vault.bitwarden.com';

/** A skew beyond one TOTP period gets flagged; smaller values are shown as in sync. */
const SKEW_ALERT_SECONDS = 30;

type Tone = 'ok' | 'bad' | 'muted';

function Dot({ tone }: { tone: Tone }) {
  const color =
    tone === 'ok'
      ? 'bg-[var(--color-primary)]'
      : tone === 'bad'
        ? 'bg-[var(--color-destructive)]'
        : 'bg-[var(--color-muted-foreground)]';
  return <span className={'inline-block h-2 w-2 shrink-0 rounded-full ' + color} aria-hidden />;
}

interface EnvironmentPanelProps {
  diagnosis: VaultDiagnostics | null;
  loading: boolean;
  /** Hide the install guide even when the CLI is missing (settings view). */
  compact?: boolean;
  onRetest: () => void;
  /** Called after the server address changed so the owner can re-probe status. */
  onServerChanged?: () => void;
}

/**
 * The environment check shown on the login screen.
 *
 * Two rows: the Bitwarden CLI (found where, which version, installed how —
 * and the install guide when missing) and the server (configured or cloud
 * default, reachable, certificate trusted, clock in sync), each with the
 * fix for the failure it reports. Everything it shows comes from
 * `vault_diagnose`; nothing here guesses.
 */
export function EnvironmentPanel({
  diagnosis,
  loading,
  compact = false,
  onRetest,
  onServerChanged,
}: EnvironmentPanelProps) {
  const { t } = useTranslation();
  const cli = diagnosis?.cli ?? null;
  const server: ServerDiagnosis | null = diagnosis?.server ?? null;
  const [guideOpen, setGuideOpen] = useState(!compact);
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [needsLogout, setNeedsLogout] = useState(false);

  const cliMissing = cli !== null && !cli.found;
  const showGuide = cliMissing && (guideOpen || !compact);

  const saveServer = async (value: string) => {
    setSaving(true);
    try {
      await vaultSetServer(value);
      toast.success(t('vault:diag.server.saved'));
      setEditing(false);
      setNeedsLogout(false);
      onServerChanged?.();
    } catch (e) {
      const parsed = parseError(e);
      if (parsed.code === 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT') {
        setNeedsLogout(true);
        return;
      }
      toast.error(t('vault:invalidServerUrl'));
    } finally {
      setSaving(false);
    }
  };

  const logoutThenRetry = async () => {
    try {
      await vaultLogout();
      setNeedsLogout(false);
      onServerChanged?.();
    } catch (e) {
      toast.error(parseError(e).message);
    }
  };

  const cliTone: Tone = cli === null ? 'muted' : cli.found ? 'ok' : 'bad';
  const serverTone: Tone =
    server === null
      ? 'muted'
      : server.reachable === null || server.reachable === undefined
        ? 'muted'
        : !server.reachable ||
            server.tlsTrusted === false ||
            Math.abs(server.clockSkewSeconds ?? 0) >= SKEW_ALERT_SECONDS
          ? 'bad'
          : 'ok';

  const channelLabel =
    cli?.kind && ['official', 'winget', 'choco', 'npm', 'scoop'].includes(cli.kind)
      ? t(`vault:install.${cli.kind}`)
      : (cli?.kind ?? '');

  return (
    <section className="flex flex-col gap-3 text-sm" aria-label={t('vault:diag.title')}>
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{t('vault:diag.title')}</h3>
        <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={onRetest}>
          {loading ? t('vault:diag.checking') : t('vault:diag.retest')}
        </Button>
      </div>

      {/* --- Bitwarden CLI --- */}
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Dot tone={cliTone} />
          <span className="font-medium">{t('vault:diag.cli.label')}</span>
          <span className="text-[var(--color-muted-foreground)]">
            {cli === null
              ? t('vault:diag.checking')
              : cli.found
                ? cli.version
                  ? t('vault:diag.cli.ok', { version: cli.version, channel: channelLabel })
                  : t('vault:diag.cli.okNoVersion', { channel: channelLabel })
                : t('vault:diag.cli.missing')}
          </span>
          {cliMissing && compact && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setGuideOpen((v) => !v)}
            >
              {guideOpen ? t('vault:diag.cli.hideGuide') : t('vault:diag.cli.showGuide')}
            </Button>
          )}
        </div>
        {cli?.path && (
          <span className="pl-4 text-xs text-[var(--color-muted-foreground)]">
            {t('vault:diag.cli.path', { path: cli.path })}
          </span>
        )}
        {cli?.kind === 'npm' && !cli.nodeOnPath && (
          <span className="pl-4 text-xs text-[var(--color-destructive)]">
            {t('vault:diag.cli.nodeMissing')}
          </span>
        )}
      </div>
      {showGuide && (
        <CliInstallGuide
          tools={cli?.installTools ?? null}
          searchedPaths={cli?.searchedPaths ?? []}
          kind={cli?.kind}
          nodeOnPath={cli?.nodeOnPath}
          onRetest={onRetest}
        />
      )}

      {/* --- Server --- */}
      {server && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Dot tone={serverTone} />
            <span className="font-medium">{t('vault:diag.server.label')}</span>
            <span className="break-all text-[var(--color-muted-foreground)]">
              {server.configured
                ? t('vault:diag.server.configured', { url: server.url })
                : t('vault:diag.server.defaultCloud', { url: server.url })}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-4 text-xs text-[var(--color-muted-foreground)]">
            {loading ? (
              <span>{t('vault:diag.server.probing')}</span>
            ) : server.reachable === null || server.reachable === undefined ? (
              <span>{t('vault:diag.server.notProbed')}</span>
            ) : server.reachable ? (
              <span className="text-[var(--color-foreground)]">
                {t('vault:diag.server.reachable', { ms: server.latencyMs ?? 0 })}
              </span>
            ) : (
              <span className="text-[var(--color-destructive)]">
                {t('vault:diag.server.unreachable')}
                {server.issue && ': ' + t(`vault:diag.server.issue.${server.issue}`)}
              </span>
            )}
            {server.tlsTrusted === true && <span>{t('vault:diag.server.tlsOk')}</span>}
            {server.tlsTrusted === false && (
              <span className="text-[var(--color-destructive)]">
                {t('vault:diag.server.tlsRejected')}
              </span>
            )}
            {server.clockSkewSeconds !== null && server.clockSkewSeconds !== undefined && (
              <span
                className={
                  Math.abs(server.clockSkewSeconds) >= SKEW_ALERT_SECONDS
                    ? 'text-[var(--color-destructive)]'
                    : undefined
                }
              >
                {Math.abs(server.clockSkewSeconds) >= SKEW_ALERT_SECONDS
                  ? t('vault:diag.server.clockSkew', { seconds: Math.abs(server.clockSkewSeconds) })
                  : t('vault:diag.server.clockOk', { seconds: Math.abs(server.clockSkewSeconds) })}
              </span>
            )}
          </div>
          {diagnosis?.caCert && (
            <p className="pl-4 text-xs text-[var(--color-muted-foreground)]">
              {t('vault:diag.server.fix.caActive', { path: diagnosis.caCert })}
            </p>
          )}
          {!loading && server.reachable === false && (
            <p className="pl-4 text-xs">
              {server.issue === 'tls'
                ? t('vault:diag.server.fix.tls')
                : server.issue === 'dns' || server.issue === 'refused'
                  ? t('vault:diag.server.fix.checkUrl')
                  : server.issue === 'timeout'
                    ? t('vault:diag.server.fix.network')
                    : t('vault:diag.server.fix.checkUrl')}
            </p>
          )}
          {Math.abs(server.clockSkewSeconds ?? 0) >= SKEW_ALERT_SECONDS && (
            <p className="pl-4 text-xs">{t('vault:diag.server.fix.clock')}</p>
          )}

          {!editing && server.reachable === false && server.issue !== 'tls' && (
            <div className="pl-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setUrl(server.configured ? server.url : '');
                  setEditing(true);
                }}
              >
                {t('vault:diag.server.set')}
              </Button>
            </div>
          )}
          {!editing && !server.configured && (
            <div className="pl-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setUrl('');
                  setEditing(true);
                }}
              >
                {t('vault:diag.server.set')}
              </Button>
            </div>
          )}
          {editing && (
            <form
              className="flex flex-col gap-2 pl-4"
              onSubmit={(e) => {
                e.preventDefault();
                void saveServer(url);
              }}
            >
              <label className="flex flex-col gap-1 text-xs">
                <span>{t('vault:diag.server.setHint')}</span>
                <Input
                  value={url}
                  placeholder={t('vault:diag.server.placeholder')}
                  onChange={(e) => setUrl(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={saving || url.trim().length === 0}>
                  {t('vault:diag.server.save')}
                </Button>
                {!server.configured && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void saveServer(CLOUD_URL)}
                  >
                    {t('vault:diag.server.resetCloud')}
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  {t('vault:diag.server.cancel')}
                </Button>
              </div>
            </form>
          )}
          {needsLogout && (
            <div className="flex flex-wrap items-center gap-2 pl-4 text-xs">
              <span>{t('vault:diag.server.needsLogout')}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void logoutThenRetry()}
              >
                {t('vault:diag.server.logout')}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
