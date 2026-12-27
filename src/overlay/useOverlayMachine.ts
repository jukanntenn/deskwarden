import { useReducer } from 'react';

/** Overlay lifecycle states (spec 07 §5.7). */
export type OverlayState =
  'hidden' | 'summoning' | 'visible' | 'searching' | 'selecting' | 'injecting';

export type OverlayAction =
  | { type: 'SUMMON' }
  | { type: 'SHOWN' }
  | { type: 'SEARCH' }
  | { type: 'SELECT' }
  | { type: 'INJECT_START' }
  | { type: 'INJECT_DONE' }
  | { type: 'INJECT_FAILED' }
  | { type: 'HIDE' };

/**
 * Pure reducer — no timers/side effects (spec 07 §5.7). Timer-driven
 * transitions are dispatched from the hook.
 */
export function overlayReducer(state: OverlayState, action: OverlayAction): OverlayState {
  switch (action.type) {
    case 'SUMMON':
      return state === 'hidden' ? 'summoning' : state;
    case 'SHOWN':
      return state === 'summoning' ? 'visible' : state;
    case 'SEARCH':
      return state === 'visible' || state === 'searching' ? 'searching' : state;
    case 'SELECT':
      return state === 'searching' || state === 'visible' ? 'selecting' : state;
    case 'INJECT_START':
      return state === 'selecting' ? 'injecting' : state;
    case 'INJECT_DONE':
      return state === 'injecting' ? 'hidden' : state;
    case 'INJECT_FAILED':
      // The fill could not be delivered; return to the interactive state so
      // the overlay (kept visible by the backend) shows the error and stays
      // usable for a retry or Escape.
      return state === 'injecting' || state === 'selecting' ? 'visible' : state;
    case 'HIDE':
      return 'hidden';
    default:
      return state;
  }
}

export function useOverlayMachine() {
  return useReducer(overlayReducer, 'hidden' as OverlayState);
}
