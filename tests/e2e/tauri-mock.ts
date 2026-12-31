import type { Page } from '@playwright/test';

export interface MockItem {
  id: string;
  name: string;
  username: string | null;
  uris: string[];
  cipher_type: number;
  favorite: boolean;
  folder_id: string | null;
}

export interface MockUpdate {
  version: string;
  current_version: string;
  body: string;
  date: string | null;
}

export interface MockConfig {
  vaultState?: 'unauthenticated' | 'locked' | 'unlocked';
  userEmail?: string | null;
  serverUrl?: string | null;
  settings?: Record<string, unknown>;
  items?: MockItem[];
  twoFactor?: boolean;
  providers?: { method: number; name: string }[];
  masterPassword?: string;
  totpCode?: string;
  emailCode?: string;
  updaterUpdate?: MockUpdate | null;
  diagnosis?: Record<string, unknown> | null;
  /** Per-URL probe overrides for `vault_probe_server` (default: reachable 23 ms). */
  probeResults?: Record<string, Record<string, unknown>>;
  probeError?: { code: string; message: string; suggestion?: string } | null;
  /** Server the seeded account lives on: login fails elsewhere (unconfigured → cloud error). */
  accountServerUrl?: string | null;
  diagnoseError?: { code: string; message: string; suggestion?: string } | null;
  serverChangeError?: { code: string; message: string; suggestion?: string } | null;
  appVersion?: string;
  listError?: { code: string; message: string; suggestion?: string } | null;
  injectError?: { code: string; message: string; suggestion?: string } | null;
  installError?: { code: string; message: string; suggestion?: string } | null;
  statusError?: { code: string; message: string; suggestion?: string } | null;
  settingsGetError?: { code: string; message: string } | null;
  settingsUpdateError?: { code: string; message: string } | null;
  delays?: Record<string, number>;
  now?: number;
}

export const DEFAULT_ITEMS: MockItem[] = [
  {
    id: 'item-github',
    name: 'GitHub',
    username: 'alice@example.com',
    uris: ['https://github.com'],
    cipher_type: 1,
    favorite: true,
    folder_id: 'dev',
  },
  {
    id: 'item-gmail',
    name: 'Gmail',
    username: 'alice@gmail.com',
    uris: ['https://mail.google.com'],
    cipher_type: 1,
    favorite: false,
    folder_id: null,
  },
  {
    id: 'item-bank',
    name: 'Bank of Example',
    username: 'alice-bank',
    uris: ['https://bank.example.com'],
    cipher_type: 1,
    favorite: false,
    folder_id: 'finance',
  },
  {
    id: 'item-recovery',
    name: 'Recovery codes',
    username: null,
    uris: [],
    cipher_type: 2,
    favorite: false,
    folder_id: null,
  },
];

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  theme: 'system',
  language: null,
  hotkey: 'Ctrl+Alt+\\',
  autofill_default_action: 'username_then_password',
  auto_lock: 'on_app_exit',
  last_email: null,
  overlay_width: null,
  overlay_height: null,
};

/**
 * Browser-side Tauri IPC mock. Installed via `page.addInitScript` so the app's
 * `invoke()` / `listen()` calls hit an in-page state machine that mirrors the
 * Rust command surface (spec 03/05/06/09/12).
 */
export function tauriMockInit(config: MockConfig) {
  const state = {
    vaultState: config.vaultState ?? 'unauthenticated',
    userEmail: config.userEmail ?? null,
    serverUrl: config.serverUrl ?? null,
    settings: { ...config.settings } as Record<string, unknown>,
    items: config.items ?? [],
    twoFactor: config.twoFactor ?? false,
    providers: config.providers ?? [
      { method: 0, name: 'Authenticator' },
      { method: 1, name: 'Email' },
    ],
    masterPassword: config.masterPassword ?? 'Dw!E2E-Vault-2026#kQ7',
    totpCode: config.totpCode ?? '123456',
    emailCode: config.emailCode ?? '654321',
    updaterUpdate: config.updaterUpdate ?? null,
    diagnosis: config.diagnosis ?? null,
    probeResults: config.probeResults ?? {},
    probeError: config.probeError ?? null,
    accountServerUrl: config.accountServerUrl ?? null,
    diagnoseError: config.diagnoseError ?? null,
    serverChangeError: config.serverChangeError ?? null,
    appVersion: config.appVersion ?? '0.2.0-alpha.5',
    listError: config.listError ?? null,
    injectError: config.injectError ?? null,
    installError: config.installError ?? null,
    statusError: config.statusError ?? null,
    settingsGetError: config.settingsGetError ?? null,
    settingsUpdateError: config.settingsUpdateError ?? null,
    delays: { ...config.delays } as Record<string, number>,
    calls: [] as { cmd: string; args: Record<string, unknown> }[],
    listeners: [] as { event: string; handler: number; id: number }[],
    eventSeq: 0,
    settingsLoads: 0,
  };

  const callbacks = new Map<number, (payload: unknown) => void>();
  let callbackSeq = 0;

  const emit = (event: string, payload: unknown) => {
    const evt = { event, id: state.eventSeq, payload };
    for (const listener of state.listeners.filter((l) => l.event === event)) {
      const cb = callbacks.get(listener.handler);
      if (cb) cb(evt);
    }
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const internals = {
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      state.calls.push({ cmd, args });
      const delay = state.delays[cmd] ?? 0;
      if (delay > 0) await sleep(delay);

      switch (cmd) {
        case 'vault_status': {
          if (state.statusError) throw state.statusError;
          return {
            state: state.vaultState,
            server_url: state.serverUrl,
            user_email: state.userEmail,
          };
        }
        case 'vault_login': {
          const email = String(args.email ?? '');
          const password = String(args.password ?? '');
          const method = args.method as number | null;
          const code = args.code as string | null;
          if (state.accountServerUrl && state.serverUrl !== state.accountServerUrl) {
            if (state.serverUrl === null) {
              throw {
                code: 'VAULT_SERVER_UNCONFIGURED',
                message: 'No vault server configured',
                context: { url: 'https://vault.bitwarden.com' },
                suggestion: 'set_server_url',
              };
            }
            throw {
              code: 'VAULT_AUTH_FAILED',
              message: 'Invalid email or password',
              suggestion: 'check_credentials',
            };
          }
          if (password !== state.masterPassword) {
            throw {
              code: 'VAULT_AUTH_FAILED',
              message: 'Invalid email or password',
              suggestion: 'check_credentials',
            };
          }
          if (state.twoFactor) {
            if (method === null || method === undefined) {
              throw {
                code: 'VAULT_TWO_FACTOR_REQUIRED',
                message: 'Two-factor authentication required',
                context: { providers: state.providers },
                suggestion: 'choose_two_factor_method',
              };
            }
            const provider = state.providers.find((p) => p.method === method);
            if (!provider) {
              throw {
                code: 'VAULT_TWO_FACTOR_METHOD_UNAVAILABLE',
                message: 'That verification method is not enabled',
                suggestion: 'choose_two_factor_method',
              };
            }
            if (method === 1 && (code === null || code === undefined || code === '')) {
              return { status: 'twoFactorCodeSent', method: 1 };
            }
            const expected = method === 1 ? state.emailCode : state.totpCode;
            if (code !== expected) {
              throw {
                code: 'VAULT_TWO_FACTOR_INVALID',
                message: 'Invalid two-factor code',
                suggestion: 'retry_totp',
              };
            }
          }
          state.vaultState = 'unlocked';
          state.userEmail = email;
          return { status: 'loggedIn' };
        }
        case 'vault_unlock': {
          if (String(args.password ?? '') !== state.masterPassword) {
            throw {
              code: 'VAULT_AUTH_FAILED',
              message: 'Invalid email or password',
              suggestion: 'check_credentials',
            };
          }
          state.vaultState = 'unlocked';
          return null;
        }
        case 'vault_lock':
          state.vaultState = 'locked';
          return null;
        case 'vault_logout':
          state.vaultState = 'unauthenticated';
          state.userEmail = null;
          return null;
        case 'vault_sync':
          return null;
        case 'vault_list_items':
          if (state.listError) throw state.listError;
          if (state.vaultState !== 'unlocked') {
            throw { code: 'VAULT_LOCKED', message: 'Vault is locked', suggestion: 'go_unlock' };
          }
          return state.items;
        case 'vault_diagnose': {
          if (state.diagnoseError) throw state.diagnoseError;
          if (state.diagnosis) return state.diagnosis;
          const configured = state.serverUrl !== null;
          return {
            cli: {
              found: true,
              path: 'C:////Tools////bw.exe',
              kind: 'official',
              version: '2026.11.2',
              nodeOnPath: true,
              installTools: { node: true, npm: true, winget: true, choco: false },
              searchedPaths: [],
            },
            status: {
              state: state.vaultState,
              server_url: state.serverUrl,
              user_email: state.userEmail,
            },
            statusError: null,
            server: {
              configured,
              url: state.serverUrl ?? 'https://vault.bitwarden.com',
              reachable: true,
              latencyMs: 18,
              httpStatus: 200,
              issue: null,
              tlsTrusted: true,
              clockSkewSeconds: 0,
            },
            caCert: null,
          };
        }
        case 'vault_set_server': {
          if (state.serverChangeError) throw state.serverChangeError;
          if (state.vaultState !== 'unauthenticated') {
            throw {
              code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
              message: 'Sign out before changing the server address',
              suggestion: 'logout_first',
            };
          }
          const rawUrl = String(args.url ?? '').trim();
          if (!/^https?:\/\/[^\s/?#]\S*$/i.test(rawUrl)) {
            throw {
              code: 'CONFIG_INVALID_SERVER_URL',
              message: 'Invalid server URL',
              context: { url: rawUrl },
              suggestion: 'check_server_url',
            };
          }
          state.serverUrl = rawUrl.replace(/\/+$/, '');
          return {
            state: state.vaultState,
            server_url: state.serverUrl,
            user_email: state.userEmail,
          };
        }
        case 'vault_probe_server': {
          if (state.probeError) throw state.probeError;
          const url = String(args.url ?? '');
          const custom = state.probeResults[url];
          if (custom) return custom;
          return {
            reachable: true,
            latencyMs: 23,
            httpStatus: 200,
            issue: null,
            tlsTrusted: true,
            clockSkewSeconds: 0,
          };
        }
        case 'app_version':
          return state.appVersion;
        case 'overlay_hide':
        case 'overlay_summon':
          return null;
        case 'autofill_inject':
          if (state.injectError) throw state.injectError;
          return null;
        case 'settings_get': {
          state.settingsLoads += 1;
          if (state.settingsGetError) throw state.settingsGetError;
          return { ...state.settings };
        }
        case 'settings_update': {
          if (state.settingsUpdateError) throw state.settingsUpdateError;
          const patch = (args.patch ?? {}) as Record<string, unknown>;
          if (typeof patch.hotkey === 'string') {
            const hk = patch.hotkey;
            if (!hk.includes('+') || hk.startsWith('+') || hk.endsWith('+')) {
              throw {
                code: 'CONFIG_INVALID_HOTKEY',
                message: 'Invalid hotkey',
                suggestion: 'report_issue',
              };
            }
          }
          state.settings = { ...state.settings, ...patch };
          return null;
        }
        case 'updater_check':
          return state.updaterUpdate;
        case 'updater_install':
          if (state.installError) throw state.installError;
          return null;
        case 'updater_relaunch':
          return null;
        case 'plugin:event|listen': {
          const id = ++state.eventSeq;
          state.listeners.push({
            event: String(args.event),
            handler: Number(args.handler),
            id,
          });
          return id;
        }
        case 'plugin:event|unlisten': {
          state.listeners = state.listeners.filter(
            (l) => !(l.event === String(args.event) && l.id === Number(args.eventId))
          );
          return null;
        }
        case 'plugin:event|emit':
          emit(String(args.event), args.payload);
          return null;
        default:
          throw { code: 'INTERNAL_ERROR', message: `Unmocked command: ${cmd}` };
      }
    },
    transformCallback: (callback: (payload: unknown) => void, once = false) => {
      const id = ++callbackSeq;
      callbacks.set(id, (payload) => {
        if (once) callbacks.delete(id);
        callback(payload);
      });
      return id;
    },
    unregisterCallback: (id: number) => {
      callbacks.delete(id);
    },
    convertFileSrc: (path: string) => path,
  };

  const win = window as unknown as Record<string, unknown>;
  win.__TAURI_INTERNALS__ = internals;
  win.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  win.__E2E__ = {
    state,
    emit,
    getCalls: (cmd: string) => state.calls.filter((c) => c.cmd === cmd).map((c) => c.args),
    allCalls: () => state.calls.slice(),
    clearCalls: () => {
      state.calls.length = 0;
    },
    set: (patch: Record<string, unknown>) => {
      Object.assign(state, patch);
    },
    setSettings: (patch: Record<string, unknown>) => {
      Object.assign(state.settings, patch);
    },
    setDelay: (cmd: string, ms: number) => {
      state.delays[cmd] = ms;
    },
  };
}

export interface InstallOptions extends MockConfig {
  settings?: Record<string, unknown>;
}

/** Install the Tauri mock on a page with sensible defaults. */
export async function installTauriMock(page: Page, options: InstallOptions = {}) {
  const config: MockConfig = {
    ...options,
    settings: { ...DEFAULT_SETTINGS, ...options.settings },
    items: options.items ?? DEFAULT_ITEMS,
  };
  await page.addInitScript(tauriMockInit, config);
}
