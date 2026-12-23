import type { SoundBank } from '@open-northland/data';
import type { Camera } from '@open-northland/render/data';
import { ONE, tileToScreen } from '@open-northland/render/data';
import type { Entity, SimEvent, WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  JINGLE_COMBAT_INTERVAL_S,
  JINGLE_DEATH,
  JINGLE_DUCK_DEATH_DB,
  JINGLE_HOUSE_BUILT,
} from '../../../src/data/bank/bindings.js';
import {
  buildSoundIndex,
  defaultBindings,
  directAudio,
  isCompletionJingle,
  OneShotArbiter,
} from '../../../src/index.js';

/** How deep a jingle dips the music: by its rank, scaled by the share it rings at, and not at all for a
 *  death in a fight, which then rings once per its combat interval. */

const LOCAL = 0;
const DEATH_FILE = 'jingles/jingles_death.wav';
const HOUSE_FILE = 'jingles/jingles_housebuilt.wav';
const bank: SoundBank = {
  staticGroups: [],
  ambient: [],
  jingles: [
    { name: '', musicType: JINGLE_DEATH, sfx: [{ file: DEATH_FILE, params: [] }] },
    { name: '', musicType: JINGLE_HOUSE_BUILT, sfx: [{ file: HOUSE_FILE, params: [] }] },
  ],
  humanVoices: [],
  attackAlerts: [],
  animalCalls: [],
};
const index = buildSoundIndex(bank, [], []);
const CANVAS_W = 800;
const CANVAS_H = 600;
const centre = tileToScreen(5, 5);
const camera: Camera = { offsetX: CANVAS_W / 2 - centre.x, offsetY: CANVAS_H / 2 - centre.y, scale: 1 };
/** A half-cell node on screen, and one far past its edge. */
const ON_SCREEN = { hx: 11, hy: 10 };
/** Deaths spread over this many neighbouring nodes, each its own key outside a fight. */
const NEARBY_NODES = 3;

function snapshot(col: number): WorldSnapshot {
  return {
    tick: 1,
    entities: [{ id: 7, components: { Position: { x: col * ONE, y: 5 * ONE }, Owner: { player: LOCAL } } }],
    events: [],
  };
}

function direct(events: readonly SimEvent[], col = 5, tense = false) {
  return directAudio({
    events,
    snapshot: snapshot(col),
    camera,
    canvasW: CANVAS_W,
    canvasH: CANVAS_H,
    index,
    bindings: defaultBindings(),
    localPlayer: LOCAL,
    ...(tense ? { tense: true } : {}),
  }).oneShots;
}

const death = (n: number): SimEvent => ({
  kind: 'settlerDied',
  entity: n as Entity,
  cause: 'damage',
  player: LOCAL,
  at: { hx: ON_SCREEN.hx + (n % NEARBY_NODES), hy: ON_SCREEN.hy },
});

describe('jingle duck depth', () => {
  it('rings a death in a fight without a duck, once per its combat interval', () => {
    const [calm] = direct([death(0)]);
    expect(calm?.jingleDuckDb).toBe(JINGLE_DUCK_DEATH_DB);
    const [first] = direct([death(0)], 5, true);
    expect(first?.duckMusicMs).toBeUndefined();
    expect(first?.jingleDuckDb).toBeUndefined();
    const intervalS = JINGLE_COMBAT_INTERVAL_S.get(JINGLE_DEATH) ?? 0;
    expect(first?.cooldownS).toBe(intervalS);
    const arbiter = new OneShotArbiter();
    expect(arbiter.decide(direct([death(0)], 5, true), 0)).toHaveLength(1);
    // Every later fall inside the interval, wherever it lies, folds into the first.
    for (let n = 1; n < intervalS; n++) {
      const offered = direct([death(n)], 5, true);
      expect(offered).toHaveLength(1);
      expect(arbiter.decide(offered, n)).toEqual([]);
    }
    expect(arbiter.decide(direct([death(0)], 5, true), intervalS)).toHaveLength(1);
  });
});

describe('jingles switch', () => {
  it('silences the jingles for something done, never a death', () => {
    const arbiter = new OneShotArbiter();
    arbiter.setCompletionJingles(false);
    const [house] = direct([{ kind: 'buildingFinished', entity: 7 as Entity }]);
    const [fall] = direct([death(0)]);
    if (house === undefined || fall === undefined) throw new Error('both jingles should be offered');
    expect(isCompletionJingle(house)).toBe(true);
    expect(isCompletionJingle(fall)).toBe(false);
    expect(arbiter.decide([house], 0)).toEqual([]);
    expect(arbiter.decide([fall], 0)).toHaveLength(1);
    arbiter.setCompletionJingles(true);
    expect(arbiter.decide([house], JINGLE_COMBAT_INTERVAL_S.get(JINGLE_DEATH) ?? 0)).toHaveLength(1);
  });
});
