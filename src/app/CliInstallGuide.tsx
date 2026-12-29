import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { installOptions, recommendedIndex } from '../lib/installGuide';
import type { InstallTools } from '../lib/types';
import { Button } from '../components/ui/button';

/** Copies to the clipboard and flashes "copied" for a moment. */
function useCopy() {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard access can be denied; the command is still selectable.
    }
    setCopied(text);
    window.setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500);
  };
  const label = (text: string) =>
    copied === text ? t('vault:install.copied') : t('vault:install.copy');
  return { copy, label };
}

interface CliInstallGuideProps {
  /** Tools detected by `vault_diagnose`; `null` while unknown. */
  tools: InstallTools | null;
  searchedPaths: string[];
  /** Kind of the resolved bw, to explain the npm-needs-node case. */
  kind?: string | null;
  nodeOnPath?: boolean;
  onRetest?: () => void;
}

/**
 * Install guidance for a missing Bitwarden CLI.
 *
 * The methods are ordered by what works on this machine (see
 * `installOptions`): with Node present, npm first — it works from any shell
 * and needs no admin rights; `winget` comes with the note that it must NOT
 * run from an elevated terminal, the failure the user is most likely to hit.
 */
export function CliInstallGuide({
  tools,
  searchedPaths,
  kind,
  nodeOnPath,
  onRetest,
}: CliInstallGuideProps) {
  const { t } = useTranslation();
  const { copy, label } = useCopy();
  const options = installOptions(tools ?? { node: false, npm: false, winget: false, choco: false });
  const recommended = recommendedIndex(options);
  const npmNeedsNode = kind === 'npm' && nodeOnPath === false;

  return (
    <div className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-sm">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('vault:install.title')}</h3>
        <p className="text-xs text-[var(--color-muted-foreground)]">{t('vault:install.intro')}</p>
        {npmNeedsNode && (
          <p className="text-xs text-[var(--color-destructive)]">
            {t('vault:diag.cli.nodeMissing')}
          </p>
        )}
      </div>

      <ol className="flex flex-col gap-3">
        {options.map((opt, i) => {
          const channelLabel = t(`vault:install.${opt.channel}`);
          const isRecommended = i === recommended;
          return (
            <li key={opt.channel} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{channelLabel}</span>
                {isRecommended && (
                  <span className="rounded bg-[var(--color-secondary)] px-1.5 py-0.5 text-xs text-[var(--color-secondary-foreground)]">
                    {t('vault:install.recommended')}
                  </span>
                )}
                {opt.needsNode && tools && !tools.node && (
                  <span className="text-xs text-[var(--color-muted-foreground)]">
                    {t('vault:install.nodeMissing')}
                  </span>
                )}
              </div>
              {opt.command && (
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded bg-[var(--color-secondary)] px-2 py-1 font-mono text-xs break-all">
                    {opt.command}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copy(opt.command!)}
                  >
                    {label(opt.command)}
                  </Button>
                </div>
              )}
              {opt.url && (
                <a
                  href={opt.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[var(--color-primary)] underline"
                >
                  {opt.url}
                </a>
              )}
              {opt.channel === 'winget' && (
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {t('vault:install.wingetNote')}
                </p>
              )}
              {opt.channel === 'official' && (
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  {t('vault:install.officialNote')}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--color-muted-foreground)]">
          {t('vault:install.restart')}
        </span>
        {onRetest && (
          <Button type="button" size="sm" variant="outline" onClick={onRetest}>
            {t('vault:install.retest')}
          </Button>
        )}
      </div>

      <details className="text-xs text-[var(--color-muted-foreground)]">
        <summary className="cursor-pointer select-none">{t('vault:install.moreOptions')}</summary>
        <p className="mt-1">{t('vault:install.override')}</p>
        {searchedPaths.length > 0 && (
          <p className="mt-1">
            {t('vault:diag.cli.searched', { paths: searchedPaths.join(', ') })}
          </p>
        )}
      </details>
    </div>
  );
}
