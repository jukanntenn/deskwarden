import { describe, expect, it } from 'vitest';

import {
  CLOUD_EU_URL,
  CLOUD_US_URL,
  initialServerUrl,
  looksLikeServerUrl,
  presetFor,
  serverHost,
} from './server';
import type { ServerDiagnosis } from './types';

const SERVER: ServerDiagnosis = {
  configured: true,
  url: 'https://vault.example.com',
  reachable: true,
  latencyMs: 18,
  httpStatus: 200,
  issue: null,
  tlsTrusted: true,
  clockSkewSeconds: 0,
};

describe('presetFor', () => {
  it('treats an unconfigured profile as the implicit US cloud', () => {
    expect(presetFor(null, false)).toBe('us');
    expect(presetFor(CLOUD_EU_URL, false)).toBe('us');
    expect(presetFor('', true)).toBe('us');
    expect(presetFor(null, true)).toBe('us');
  });

  it('matches both cloud regions regardless of case and trailing slash', () => {
    expect(presetFor(CLOUD_US_URL, true)).toBe('us');
    expect(presetFor(`${CLOUD_US_URL}/`, true)).toBe('us');
    expect(presetFor(CLOUD_EU_URL, true)).toBe('eu');
    expect(presetFor(`${CLOUD_EU_URL.toUpperCase()}//`, true)).toBe('eu');
  });

  it('treats any other configured URL as self-hosted', () => {
    expect(presetFor('https://vault.example.com', true)).toBe('self');
    expect(presetFor('http://localhost:8080', true)).toBe('self');
  });
});

describe('initialServerUrl', () => {
  it('only prefills a configured custom server', () => {
    expect(initialServerUrl(null)).toBe('');
    expect(initialServerUrl({ ...SERVER, configured: false, url: CLOUD_US_URL })).toBe('');
    expect(initialServerUrl({ ...SERVER, url: CLOUD_US_URL })).toBe('');
    expect(initialServerUrl(SERVER)).toBe('https://vault.example.com');
  });
});

describe('serverHost', () => {
  it('returns the host with port and falls back to the raw input', () => {
    expect(serverHost('https://vault.example.com:8443/path?x=1')).toBe('vault.example.com:8443');
    expect(serverHost('not a url')).toBe('not a url');
    // Parses, but has no host → keep the raw text rather than an empty label.
    expect(serverHost('file:///tmp/vault')).toBe('file:///tmp/vault');
  });
});

describe('looksLikeServerUrl', () => {
  it('accepts http(s) URLs and rejects partial input', () => {
    expect(looksLikeServerUrl('https://vault.example.com')).toBe(true);
    expect(looksLikeServerUrl('  HTTP://localhost:8080/path  ')).toBe(true);
    expect(looksLikeServerUrl('vault.example.com')).toBe(false);
    expect(looksLikeServerUrl('https://')).toBe(false);
    expect(looksLikeServerUrl('https://vault example.com')).toBe(false);
    expect(looksLikeServerUrl('ftp://vault.example.com')).toBe(false);
  });
});
