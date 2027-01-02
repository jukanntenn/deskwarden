import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle2, ChevronDown, Globe, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { serverReason } from '../lib/errors/codes';
import { parseError } from '../lib/errors/schema';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import {
  CLOUD_EU_URL,
  CLOUD_US_URL,
  initialServerUrl,
  looksLikeServerUrl,
  presetFor,
  serverHost,
  type ServerPresetKey,
} from '../lib/server';
import { vaultProbeServer, vaultSetServer } from '../lib/settings';
import type { ServerDiagnosis, ServerProbe } from '../lib/types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

/** Debounce before probing a typed URL so each keystroke is not a request. */
const PROBE_DEBOUNCE_MS = 350;

const PRESET_ORDER: ServerPresetKey[] = ['us', 'eu', 'self'];

const KIND_KEYS: Record<ServerPresetKey, string> = {
  us: 'vault:server.kind.cloud',
  eu: 'vault:server.kind.cloudEu',
  self: 'vault:server.kind.selfHosted',
};

interface ServerPickerProps {
  server: ServerDiagnosis | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Show the recovery guidance after the cloud rejected an unconfigured profile. */
  guidance: boolean;
  /** Called with the effective URL after `bw config server` succeeded. */
  onSaved: (url: string) => void;
  /** Disable controls while a sign-in request is in flight. */
  disabled?: boolean;
}

/**
 * The login screen's vault server control.
 *
 * A compact row always names the server the CLI will talk to ("Signing in to
 * vault.bitwarden.com · Bitwarden cloud") — so an unconfigured profile that
 * silently falls back to the cloud is visible before the first sign-in.
 * Opening it reveals an inline picker with the two Bitwarden cloud regions
 * and a self-hosted address field that is live-probed as the user types.
 *
 * When `guidance` is set (the cloud rejected the credentials of an
 * unconfigured profile), the picker opens itself with an explanation and
 * labels the save action "Save & retry".
 */
export function ServerPicker({
  server,
  open,
  onOpenChange,
  guidance,
  onSaved,
  disabled = false,
}: ServerPickerProps) {
  const { t } = useTranslation();

  return (
    <div className={cn('mb-3', open && 'mb-1.5')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="server-editor"
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
        className={cn(
          'border-border bg-muted/40 hover:bg-muted focus-visible:ring-ring flex h-7 w-full items-center gap-1.5 rounded-lg border px-2.5 text-left text-[11px] transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
          open && 'bg-muted'
        )}
      >
        <Globe className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden />
        {server ? (
          <span className="min-w-0 flex-1 truncate">
            <span className="text-muted-foreground">{t('vault:server.signingInTo')} </span>
            <span className="text-foreground font-medium">{serverHost(server.url)}</span>
            <span className="text-muted-foreground">
              {' · '}
              {t(KIND_KEYS[presetFor(server.url, server.configured)])}
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground min-w-0 flex-1 truncate">
            {t('vault:server.checking')}
          </span>
        )}
        {server?.reachable === false && (
          <AlertTriangle className="text-destructive h-3.5 w-3.5 shrink-0" aria-hidden />
        )}
        <span className="text-primary shrink-0 font-medium">
          {t(open ? 'vault:server.close' : 'vault:server.change')}
        </span>
        <ChevronDown
          className={cn(
            'text-muted-foreground h-3.5 w-3.5 shrink-0 transition-transform',
            open && 'rotate-180'
          )}
          aria-hidden
        />
      </button>

      {open && (
        <ServerEditor
          server={server}
          guidance={guidance}
          disabled={disabled}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

interface ServerEditorProps {
  server: ServerDiagnosis | null;
  guidance: boolean;
  disabled: boolean;
  onClose: () => void;
  onSaved: (url: string) => void;
}

function ServerEditor({ server, guidance, disabled, onClose, onSaved }: ServerEditorProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const active = presetFor(server?.url, server?.configured ?? false);
  const [custom, setCustom] = useState<boolean | null>(null);
  const selfMode = custom ?? active === 'self';
  const [url, setUrl] = useState(() => initialServerUrl(server));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [probe, setProbe] = useState<ServerProbe | null>(null);
  const [probing, setProbing] = useState(false);

  const trimmed = url.trim();
  const probeReady = selfMode && looksLikeServerUrl(trimmed);

  // Live-probe the typed address once it looks like a URL. Responses that
  // arrive after the input changed (or the editor closed) are discarded.
  useEffect(() => {
    if (!probeReady) {
      setProbe(null);
      setProbing(false);
      return;
    }
    let cancelled = false;
    setProbing(true);
    setProbe(null);
    const timer = setTimeout(() => {
      void vaultProbeServer(trimmed).then(
        (result) => {
          if (!cancelled) {
            setProbe(result);
            setProbing(false);
          }
        },
        () => {
          if (!cancelled) {
            setProbe(null);
            setProbing(false);
          }
        }
      );
    }, PROBE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, probeReady]);

  const save = async (value: string) => {
    setSaving(true);
    setSaveError(null);
    try {
      const status = await vaultSetServer(value);
      const saved = status.server_url ?? value;
      toast.success(t('vault:server.saved', { host: serverHost(saved) }));
      onSaved(saved);
    } catch (e: unknown) {
      const parsed = parseError(e);
      if (parsed.code === 'CONFIG_INVALID_SERVER_URL') {
        setSaveError(t('vault:invalidServerUrl'));
      } else if (parsed.code === 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT') {
        setSaveError(t('vault:server.needsLogout'));
      } else {
        handleError(e);
      }
    } finally {
      setSaving(false);
    }
  };

  const choosePreset = (key: ServerPresetKey) => {
    setSaveError(null);
    if (key === 'self') {
      setCustom(true);
      return;
    }
    // Already on that region (including the implicit cloud default): nothing
    // to write to the CLI profile — just fold the picker away.
    if (key === active) {
      onClose();
      return;
    }
    void save(key === 'eu' ? CLOUD_EU_URL : CLOUD_US_URL);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save(trimmed);
  };

  const blocked = saving || disabled;

  return (
    <div
      id="server-editor"
      className="border-border bg-muted/40 animate-slide-up mt-1 flex flex-col gap-1.5 rounded-xl border p-2"
    >
      {guidance && (
        <div
          role="alert"
          className="border-warning/40 bg-warning-soft text-warning-soft-foreground rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug"
        >
          <p className="font-semibold">{t('vault:server.guidance.title')}</p>
          <p className="opacity-90">
            {t('vault:server.guidance.body', { url: server?.url ?? CLOUD_US_URL })}
          </p>
        </div>
      )}

      <div role="group" aria-label={t('vault:server.chooseLabel')} className="flex gap-1.5">
        {PRESET_ORDER.map((key) => {
          const pressed = selfMode ? key === 'self' : key === active;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={pressed}
              disabled={blocked}
              onClick={() => choosePreset(key)}
              className={cn(
                'focus-visible:ring-ring h-7 flex-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
                pressed
                  ? 'border-primary/40 bg-primary-soft text-primary-soft-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {t(`vault:server.preset.${key}`)}
            </button>
          );
        })}
      </div>

      {selfMode ? (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-1">
          <label htmlFor="server-url" className="sr-only">
            {t('vault:server.urlLabel')}
          </label>
          <div className="flex items-center gap-1.5">
            <Input
              id="server-url"
              value={url}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder={t('vault:server.placeholder')}
              aria-invalid={saveError ? true : undefined}
              aria-describedby={saveError ? 'server-url-error' : undefined}
              disabled={blocked}
              onChange={(e) => {
                setUrl(e.target.value);
                setSaveError(null);
              }}
              className="h-8 min-w-0 flex-1 px-2.5 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              className="h-8 px-2.5 text-xs"
              disabled={blocked || trimmed.length === 0}
            >
              {saving
                ? t('vault:server.saving')
                : t(guidance ? 'vault:server.saveAndRetry' : 'vault:server.save')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              disabled={blocked}
              onClick={() => {
                setCustom(false);
                setSaveError(null);
              }}
            >
              {t('vault:server.cancel')}
            </Button>
          </div>

          {probing ? (
            <p role="status" className="text-muted-foreground flex items-center gap-1 text-[11px]">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              {t('vault:server.probe.checking')}
            </p>
          ) : probe ? (
            probe.reachable && (probe.httpStatus === null || probe.httpStatus < 400) ? (
              <p role="status" className="text-success flex items-center gap-1 text-[11px]">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden />
                {t('vault:server.probe.ok', { ms: probe.latencyMs })}
              </p>
            ) : (
              <p
                role="status"
                className="text-destructive flex items-start gap-1 text-[11px] leading-snug"
              >
                <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
                {probe.reachable
                  ? t('vault:server.probe.http', { status: probe.httpStatus })
                  : t(`vault:server.probe.issue.${serverReason(probe.issue)}`)}
              </p>
            )
          ) : null}
        </form>
      ) : (
        !guidance && (
          <p className="text-muted-foreground text-[11px] leading-snug">
            {t('vault:server.cloudNote')}
          </p>
        )
      )}

      {saveError && (
        <p id="server-url-error" role="alert" className="text-destructive text-[11px] leading-snug">
          {saveError}
        </p>
      )}
    </div>
  );
}
