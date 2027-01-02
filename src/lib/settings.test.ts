import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';

import {
  autofillInject,
  configReload,
  getAppVersion,
  overlayHide,
  overlaySummon,
  settingsGet,
  settingsUpdate,
  updaterCheck,
  updaterInstall,
  updaterRelaunch,
  vaultListItems,
  vaultLock,
  vaultLogin,
  vaultDiagnose,
  vaultLogout,
  vaultProbeServer,
  vaultSetServer,
  vaultStatus,
  vaultSync,
  vaultUnlock,
} from './settings';

const invokeMock = vi.mocked(invoke);

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(undefined as never);
});

describe('settings wrappers', () => {
  it('settingsGet invokes settings_get', async () => {
    await settingsGet();
    expect(invokeMock).toHaveBeenCalledWith('settings_get');
  });

  it('settingsUpdate passes the patch', async () => {
    await settingsUpdate({ theme: 'dark' });
    expect(invokeMock).toHaveBeenCalledWith('settings_update', { patch: { theme: 'dark' } });
  });

  it('configReload invokes config_reload', async () => {
    await configReload();
    expect(invokeMock).toHaveBeenCalledWith('config_reload');
  });
});

describe('vault wrappers', () => {
  it('vaultStatus', async () => {
    await vaultStatus();
    expect(invokeMock).toHaveBeenCalledWith('vault_status');
  });

  it('vaultLogin without challenge sends null method/code', async () => {
    await vaultLogin('a@b.c', 'pw');
    expect(invokeMock).toHaveBeenCalledWith('vault_login', {
      email: 'a@b.c',
      password: 'pw',
      method: null,
      code: null,
    });
  });

  it('vaultLogin with challenge forwards method and code', async () => {
    await vaultLogin('a@b.c', 'pw', 1, '654321');
    expect(invokeMock).toHaveBeenCalledWith('vault_login', {
      email: 'a@b.c',
      password: 'pw',
      method: 1,
      code: '654321',
    });
  });

  it('unlock/lock/logout/sync/list', async () => {
    await vaultUnlock('pw');
    await vaultLock();
    await vaultLogout();
    await vaultSync();
    await vaultListItems();
    expect(invokeMock.mock.calls).toEqual([
      ['vault_unlock', { password: 'pw' }],
      ['vault_lock'],
      ['vault_logout'],
      ['vault_sync'],
      ['vault_list_items'],
    ]);
  });
});

describe('overlay + autofill wrappers', () => {
  it('overlaySummon / overlayHide', async () => {
    await overlaySummon();
    await overlayHide();
    expect(invokeMock.mock.calls).toEqual([['overlay_summon'], ['overlay_hide']]);
  });

  it('autofillInject sends only item id and action', async () => {
    await autofillInject('item-1', 'username_then_password');
    expect(invokeMock).toHaveBeenCalledWith('autofill_inject', {
      itemId: 'item-1',
      action: 'username_then_password',
    });
  });
});

describe('updater wrappers', () => {
  it('check / install / relaunch', async () => {
    await updaterCheck();
    await updaterInstall();
    await updaterRelaunch();
    expect(invokeMock.mock.calls).toEqual([
      ['updater_check'],
      ['updater_install'],
      ['updater_relaunch'],
    ]);
  });
});

describe('diagnostics + version wrappers', () => {
  it('vaultDiagnose invokes vault_diagnose', async () => {
    await vaultDiagnose();
    expect(invokeMock).toHaveBeenCalledWith('vault_diagnose');
  });

  it('vaultSetServer passes the url', async () => {
    await vaultSetServer('https://vault.example.com');
    expect(invokeMock).toHaveBeenCalledWith('vault_set_server', {
      url: 'https://vault.example.com',
    });
  });

  it('vaultProbeServer passes the url', async () => {
    await vaultProbeServer('https://vault.example.com');
    expect(invokeMock).toHaveBeenCalledWith('vault_probe_server', {
      url: 'https://vault.example.com',
    });
  });

  it('getAppVersion invokes app_version', async () => {
    await getAppVersion();
    expect(invokeMock).toHaveBeenCalledWith('app_version');
  });
});
