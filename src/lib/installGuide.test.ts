import { describe, expect, it } from 'vitest';

import { installOptions, recommendedIndex } from './installGuide';

const none = { node: false, npm: false, winget: false, choco: false };

describe('installOptions', () => {
  it('puts npm first when Node is present (works from any shell, no admin)', () => {
    const opts = installOptions({ ...none, node: true, npm: true, winget: true, choco: true });
    expect(opts[0].channel).toBe('npm');
    expect(opts[0].available).toBe(true);
    expect(opts.map((o) => o.channel)).toEqual(['npm', 'winget', 'choco', 'official', 'scoop']);
  });

  it('falls back to winget when there is no Node', () => {
    const opts = installOptions({ ...none, winget: true });
    expect(opts[0].channel).toBe('winget');
    expect(opts[0].command).toBe('winget install Bitwarden.CLI');
  });

  it('npm without node is listed but not recommended', () => {
    const opts = installOptions({ ...none, npm: true });
    expect(opts.find((o) => o.channel === 'npm')?.available).toBe(false);
    expect(opts[0].channel).toBe('official');
  });

  it('always offers the manual download as a usable last resort', () => {
    const opts = installOptions(none);
    expect(opts[recommendedIndex(opts)].channel).toBe('official');
    expect(opts.find((o) => o.channel === 'official')?.url).toContain(
      'github.com/bitwarden/clients'
    );
  });

  it('recommends the first available method', () => {
    const opts = installOptions({ ...none, choco: true });
    expect(opts[recommendedIndex(opts)].channel).toBe('choco');
  });

  it('falls back to the first option when nothing is available', () => {
    expect(
      recommendedIndex([
        { channel: 'npm', command: 'npm i -g', available: false, needsNode: true },
        { channel: 'official', command: null, available: false, needsNode: false },
      ])
    ).toBe(0);
  });
});
