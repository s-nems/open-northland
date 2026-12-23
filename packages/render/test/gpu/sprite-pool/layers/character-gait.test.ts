import type { TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { DrawItem } from '../../../../src/data/scene/index.js';
import { resolveSettlerBobId } from '../../../../src/data/sprites/settler.js';
import { characterGaitRate, settlerCharacterOf } from '../../../../src/gpu/sprite-pool/layers/character.js';
import { type MotionTrack, trackMotion } from '../../../../src/gpu/sprite-pool/presentation/motion.js';
import type { SettlerCharacterSet } from '../../../../src/gpu/textures/sprite-sheet.js';

const body = { source: {} as TextureSource, atlas: { width: 0, height: 0, frames: new Map() } };
const moving = {
  start: 0,
  dirs: 2,
  stride: 16,
  ticksPerFrame: 0.75,
  subtick: true,
  travelPerCycle: [48, 24],
};
const binding = { idle: 32, moving };
const characters: SettlerCharacterSet = {
  default: { body, binding, scale: 0.5 },
  byJob: { 7: { body, binding: { idle: 0, moving: 1 } } },
};
const item: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, state: 'moving', facing: 0 };
function fresh(): MotionTrack {
  return {
    tick: -1,
    x: 0,
    y: 0,
    lift: 0,
    prevX: 0,
    prevY: 0,
    drawX: 0,
    drawY: 0,
    rotation: 0,
    prevRotation: 0,
    drawRotation: 0,
    gaitPhase: 0,
    prevGaitPhase: 0,
    stillTicks: 0,
    snapDistance: 128,
  };
}

describe('measured walk travel', () => {
  it('keeps phase tied to distance across speed changes, turns and catch-up ticks', () => {
    const track = fresh();
    const rate = characterGaitRate({ characters }, item);
    trackMotion(track, 0, 0, 0, 1, rate);
    trackMotion(track, 1, 3, 0, 1, rate);
    expect(resolveSettlerBobId(binding, item, 1, track.gaitPhase)).toBe(2);
    trackMotion(track, 7, 12, 0, 0.5, rate);
    expect(resolveSettlerBobId(binding, item, 7, track.gaitPhase)).toBe(8);
    expect(track.drawX).toBe(7.5);
    const turned = { ...item, facing: 1 };
    trackMotion(track, 8, 12, 6, 1, characterGaitRate({ characters }, turned));
    expect(track.gaitPhase).toBe(12);
    expect(resolveSettlerBobId(binding, turned, 8, track.gaitPhase)).toBe(16);
    trackMotion(track, 9, 12, 6, 1, rate);
    expect(track.gaitPhase).toBe(12);
    trackMotion(track, 10, 500, 6, 1, rate);
    expect(track.gaitPhase).toBe(12);
  });
  it('uses a carrying clip calibration when a good changes the stride', () => {
    const loaded = {
      ...characters,
      default: {
        ...characters.default,
        binding: {
          ...binding,
          carrying: { moving: { ...moving, travelPerCycle: [24, 12] } },
        },
      },
    };
    expect(characterGaitRate({ characters: loaded }, { ...item, carrying: true })).toBe(1);
    expect(characterGaitRate({ characters: loaded }, item)).toBe(0.5);
  });
});

describe('unseen jobs', () => {
  it("draws no look for an adult of a tribe that has none for its job, and the base tribe's otherwise", () => {
    const WEREWOLF = 6;
    const SCOUT = 27;
    const wolf: SettlerCharacterSet['default'] = { body, binding };
    const table: SettlerCharacterSet = {
      ...characters,
      byTribe: { [WEREWOLF]: { default: wolf, byJob: { [SCOUT]: wolf }, unseenJobs: new Set([SCOUT]) } },
    };
    const scout: DrawItem = { ...item, tribe: WEREWOLF, jobType: SCOUT };
    expect(settlerCharacterOf(table, scout)).toBeUndefined();
    expect(settlerCharacterOf(table, { ...scout, tribe: 1 })).toBe(characters.default);
    expect(settlerCharacterOf(table, { ...scout, young: true })).toBe(wolf);
  });

  it('draws nothing for a human of a tribe with no people, of any job or age', () => {
    const NO_PEOPLE = 0;
    const table: SettlerCharacterSet = { ...characters, unseenTribes: new Set([NO_PEOPLE]) };
    expect(settlerCharacterOf(table, { ...item, tribe: NO_PEOPLE })).toBeUndefined();
    expect(settlerCharacterOf(table, { ...item, tribe: NO_PEOPLE, young: true })).toBeUndefined();
    expect(settlerCharacterOf(table, { ...item, tribe: 9 })).toBe(characters.default);
  });
});
