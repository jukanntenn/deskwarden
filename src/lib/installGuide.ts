import type { InstallTools } from './types';

/** Ways to get `bw` onto a Windows machine. */
export type InstallChannel = 'npm' | 'winget' | 'choco' | 'scoop' | 'official';

export interface InstallOption {
  channel: InstallChannel;
  /** Shell command, or `null` for the manual download. */
  command: string | null;
  /** The tooling this method needs is present on this machine. */
  available: boolean;
  /** The npm build resolves `node` at run time. */
  needsNode: boolean;
  /** Landing page for the manual method. */
  url?: string;
}

/** Lower sorts first among equally available methods. */
const PRIORITY: Record<InstallChannel, number> = {
  npm: 0,
  winget: 1,
  choco: 2,
  scoop: 3,
  official: 4,
};

/**
 * Install methods ordered for THIS machine.
 *
 * npm comes first whenever Node is present: it works from any shell, needs
 * no admin rights, and does not go through the Microsoft Store source
 * agreements that make an elevated `winget install Bitwarden.CLI` fail with
 * "The requested operation is not permitted from an administrator context".
 * Methods whose tooling is missing are listed after the usable ones, but
 * still listed — the user may want to install Node to use npm.
 */
export function installOptions(tools: InstallTools): InstallOption[] {
  const options: InstallOption[] = [
    {
      channel: 'npm',
      command: 'npm install -g @bitwarden/cli',
      available: tools.node && tools.npm,
      needsNode: true,
    },
    {
      channel: 'winget',
      command: 'winget install Bitwarden.CLI',
      available: tools.winget,
      needsNode: false,
    },
    {
      channel: 'choco',
      command: 'choco install bitwarden-cli',
      available: tools.choco,
      needsNode: false,
    },
    {
      channel: 'scoop',
      command: 'scoop install bitwarden-cli',
      // Scoop is not probed by the backend; listed as a fallback only.
      available: false,
      needsNode: false,
    },
    {
      channel: 'official',
      command: null,
      available: true,
      needsNode: false,
      url: 'https://github.com/bitwarden/clients/releases',
    },
  ];
  return options.sort(
    (a, b) => Number(b.available) - Number(a.available) || PRIORITY[a.channel] - PRIORITY[b.channel]
  );
}

/** The option the guide labels "recommended": first usable one. */
export function recommendedIndex(options: InstallOption[]): number {
  const idx = options.findIndex((o) => o.available);
  return idx === -1 ? 0 : idx;
}
