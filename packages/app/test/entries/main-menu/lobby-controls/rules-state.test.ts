import { FOG_MODE } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import {
  fogRuleComposer,
  ruleChoiceState,
} from '../../../../src/entries/main-menu/lobby-controls/rules-state.js';

it('keeps the authoritative rule until its owner acknowledges a requested change', () => {
  const change = vi.fn();
  const state = ruleChoiceState<boolean | null>([null, true, false], change);
  state.update(null, false);
  state.request(true);
  expect(change).toHaveBeenCalledWith(true);
  expect(state.value()).toBe(null);
  // An unrelated room update or a rejected request retains the authored choice.
  state.update(null, false);
  expect(state.value()).toBe(null);
  state.update(true, false);
  expect(state.value()).toBe(true);
  state.request(true);
  expect(change).toHaveBeenCalledOnce();
});

describe('fogRuleComposer - two controls behind one fog rule', () => {
  it('patches over the shown rule, and over the pending request until a view acknowledges it', () => {
    const fog = fogRuleComposer();
    expect(fog.show(FOG_MODE.CLASSIC)).toEqual({ terrainKnown: false, fogOfWar: false });
    expect(fog.request({ fogOfWar: true })).toBe(FOG_MODE.CLASSIC_FOG_OF_WAR);
    // A seat claim in the room re-shows the old rule; the request in flight is still the base.
    fog.show(FOG_MODE.CLASSIC);
    expect(fog.request({ terrainKnown: true })).toBe(FOG_MODE.RECON_FOG_OF_WAR);
    // The acknowledgement lands: the next request starts from the shown rule again.
    fog.show(FOG_MODE.RECON_FOG_OF_WAR);
    expect(fog.request({ fogOfWar: false })).toBe(FOG_MODE.RECON);
  });
});
