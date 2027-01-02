import { describe, expect, it } from 'vitest';

import { overlayReducer } from './useOverlayMachine';

describe('overlayReducer', () => {
  it('summon transitions hidden -> summoning', () => {
    expect(overlayReducer('hidden', { type: 'SUMMON' })).toBe('summoning');
  });

  it('shown transitions summoning -> visible', () => {
    expect(overlayReducer('summoning', { type: 'SHOWN' })).toBe('visible');
  });

  it('search is allowed from visible and searching', () => {
    expect(overlayReducer('visible', { type: 'SEARCH' })).toBe('searching');
    expect(overlayReducer('searching', { type: 'SEARCH' })).toBe('searching');
  });

  it('select transitions from searching/visible', () => {
    expect(overlayReducer('searching', { type: 'SELECT' })).toBe('selecting');
    expect(overlayReducer('visible', { type: 'SELECT' })).toBe('selecting');
  });

  it('inject_start then inject_done returns to hidden', () => {
    let s = overlayReducer('selecting', { type: 'INJECT_START' });
    expect(s).toBe('injecting');
    s = overlayReducer('injecting', { type: 'INJECT_DONE' });
    expect(s).toBe('hidden');
  });

  it('inject_failed returns to visible so the error stays on screen', () => {
    expect(overlayReducer('injecting', { type: 'INJECT_FAILED' })).toBe('visible');
    expect(overlayReducer('selecting', { type: 'INJECT_FAILED' })).toBe('visible');
    expect(overlayReducer('hidden', { type: 'INJECT_FAILED' })).toBe('hidden');
  });

  it('HIDE always resets to hidden', () => {
    (['visible', 'searching', 'selecting', 'injecting', 'summoning'] as const).forEach((state) => {
      expect(overlayReducer(state, { type: 'HIDE' })).toBe('hidden');
    });
  });

  it('illegal transitions are ignored (stay in current state)', () => {
    expect(overlayReducer('hidden', { type: 'SHOWN' })).toBe('hidden');
    expect(overlayReducer('visible', { type: 'INJECT_START' })).toBe('visible');
    expect(overlayReducer('visible', { type: 'SUMMON' })).toBe('visible');
    expect(overlayReducer('hidden', { type: 'SEARCH' })).toBe('hidden');
    expect(overlayReducer('hidden', { type: 'SELECT' })).toBe('hidden');
    expect(overlayReducer('visible', { type: 'INJECT_DONE' })).toBe('visible');
  });

  it('unknown actions leave the state untouched', () => {
    expect(
      overlayReducer('visible', { type: 'UNKNOWN' } as unknown as Parameters<
        typeof overlayReducer
      >[1])
    ).toBe('visible');
  });
});
