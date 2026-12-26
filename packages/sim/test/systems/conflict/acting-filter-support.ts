import { type ContentSet, parseContentSet } from '@open-northland/data';
import { expect } from 'vitest';
import { Health, isValidPlayer, Owner, Position, Settler } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import type { Simulation } from '../../../src/index.js';
import { mayEngage } from '../../../src/systems/conflict/acting.js';
import { BattleFront } from '../../../src/systems/conflict/battle-alert.js';
import { CombatIndex } from '../../../src/systems/conflict/combat-index.js';
import { engageCandidates } from '../../../src/systems/conflict/engage-candidates.js';
import { engageCombatant } from '../../../src/systems/conflict/engage-combatant.js';
import { MeleeSlots } from '../../../src/systems/conflict/melee-slots.js';
import type { CombatPass } from '../../../src/systems/conflict/pass.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from './stances/support.js';

/** What the two suites over the combat pass's filter share: the armed tower's content, and the checks that
 *  the combatants the filter leaves out would have done nothing. */

export const VIKING = 1;
export const SOLDIER_JOB = 31;
export const TOWER_TYPE = 92;
const BOW_TYPE = 20;
const ARROW_MUNITION = 1;
/** A bow whose tower reach passes the sight radius, so only the post's own reach covers its search. */
export const POST_BOW_RANGE = 30;
const POST_BOW_MIN_RANGE = 2;
export const TOWER_HITPOINTS = 1_000_000;
/** A bow reaching past the coarse neighbourhood the index rounds its presence listing up to, so only the
 *  listing at the long-reach fighters' reach can draw an archer to an enemy at its reach. */
export const FAR_BOW_RANGE = 56;
/** Half-cell columns an enemy on an archer's row stands inside its reach, still past the presence radius. */
export const IN_REACH_MARGIN = 8;

/** The fixture content with a tower posting the soldier class, armed with a bow of reach `maxRange`. */
export function postContent(maxRange = POST_BOW_RANGE): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: TOWER_TYPE,
          id: 'tower',
          kind: 'tower',
          workers: [{ jobType: SOLDIER_JOB, count: 1 }],
          footprint: { blocked: [{ dx: 0, dy: 0 }], door: { dx: 2, dy: 0 } },
        },
      ],
      weapons: [
        ...base.weapons,
        {
          typeId: BOW_TYPE,
          id: 'test_post_bow',
          tribeType: VIKING,
          jobType: SOLDIER_JOB,
          munitionType: ARROW_MUNITION,
          speed: 8,
          minRange: POST_BOW_MIN_RANGE,
          maxRange,
          damage: { '0': 40 },
        },
      ],
    }),
  );
}

/** Every combatant the filter skips this tick, run through the ladder on a freshly built pass. */
export function skippedLeaveNoTrace(sim: Simulation): number {
  const ctx = ctxOf(sim);
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('the scene has a map');
  const combatants = sim.world.canonicalQuery(Settler, Health, Position);
  const pass: CombatPass = {
    index: new CombatIndex(sim.world, ctx, terrain),
    slots: new MeleeSlots(sim.world, ctx, terrain),
    front: new BattleFront(sim.world, ctx),
    stance: { owned: false, ordered: false, mode: null, post: null },
  };
  const skipped: Entity[] = combatants.filter((e) => !mayEngage(sim.world, ctx, terrain, pass.index, e));
  const before = sim.hashState();
  for (const e of skipped) engageCombatant(sim.world, ctx, terrain, pass, e);
  expect(sim.hashState()).toBe(before);
  return skipped.length;
}

/** How the owned candidates the index did not list near a stranger answered: the filter's skip path. */
export interface FarAnswers {
  acted: number;
  refused: number;
}

/** Every combatant left out of this tick's candidates, each refused by the filter on a freshly built pass;
 *  every candidate answered alike with and without the index's near-stranger listing, the unlisted owned
 *  ones tallied into `far`. */
export function outsideCandidatesRefused(
  sim: Simulation,
  far: FarAnswers = { acted: 0, refused: 0 },
): number {
  const ctx = ctxOf(sim);
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('the scene has a map');
  const index = new CombatIndex(sim.world, ctx, terrain);
  const ready = engageCandidates(sim.world, ctx, index);
  const candidates = new Set<Entity>();
  for (let i = 0; i < ready.count; i++) candidates.add(ready.candidateAt(i));
  let outside = 0;
  for (const e of sim.world.canonicalQuery(Settler, Health, Position)) {
    if (candidates.has(e)) {
      const answer = mayEngage(sim.world, ctx, terrain, index, e);
      expect(mayEngage(sim.world, ctx, terrain, index, e, ready.nearStranger(e))).toBe(answer);
      const owner = sim.world.tryGet(e, Owner);
      if (!ready.nearStranger(e) && owner !== undefined && isValidPlayer(owner.player)) {
        if (answer) far.acted++;
        else far.refused++;
      }
      continue;
    }
    outside++;
    expect(mayEngage(sim.world, ctx, terrain, index, e)).toBe(false);
  }
  return outside;
}
