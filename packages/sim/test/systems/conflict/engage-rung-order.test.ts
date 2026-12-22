import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Building,
  Engagement,
  Health,
  JobAssignment,
  Owner,
  Position,
  Stance,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, ONE, Simulation } from '../../../src/index.js';
import { towerPostFor } from '../../../src/systems/conflict/tower-post.js';
import { combatSystem } from '../../../src/systems/index.js';
import { MILITARY_MODE, type MilitaryMode } from '../../../src/systems/readviews/index.js';
import { retribeHouse, standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { addSettlerOfTribe } from '../../fixtures/settler.js';
import { grassCellMap } from '../../fixtures/terrain.js';

/**
 * `engageCombatant` resolves one combatant through an ordered ladder of gates whose order is behavior. Each
 * case here makes an adjacent pair of rungs - or the nearest separable pair - true at once and asserts the
 * upper one's outcome, so a rung that moves fails here rather than in a golden hash.
 *
 * Three pairs cannot be separated and are deliberately absent. `busyOrFelled` / `suppressedByMoveOrder`
 * both bench silently with no side effect, so each is pinned against the flee rung instead.
 * `ignoresCombat` / `carriesKillHome` cannot hold together, since the first exempts hunters and the second
 * requires one. The empty-search rung and the swing rung are split by a data dependency, not a policy: one
 * needs a resolved target and the other needs none.
 *
 * Building the stance is not a rung, but `liveAttackOrder` mutates as it reads, so where the bench rungs
 * sit relative to it is behavior too and is pinned the same way.
 */

const VIKING = 1;
/** Another civilization, so an unowned pair is hostile by tribe alone. */
const FRANK = 2;
/** The fighter class a tower post binds; `isFighterJob` reads the role off the `soldier_unarmed` slug. */
const SOLDIER = 31;
const HARVEST_ATOMIC = 24;
const P0 = 0;
const TOWER_TYPE = 92;

interface PersonOpts {
  readonly tribe?: number;
  readonly owner?: number;
  readonly mode?: MilitaryMode;
}

function personAt(sim: Simulation, x: number, y: number, jobType: number, opts: PersonOpts = {}): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addSettlerOfTribe(sim, e, {
    tribe: opts.tribe ?? VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Health, { hitpoints: 2000, max: 2000 });
  if (opts.owner !== undefined) sim.world.add(e, Owner, { player: opts.owner });
  if (opts.mode !== undefined) sim.world.add(e, Stance, { mode: opts.mode, anchorCell: null });
  return e;
}

/** A busy settler: any running atomic benches the combat drive for its whole length. The clip is the
 *  fixture's wood harvest, chosen only because the ladder never reads which atomic is running. */
function startAtomic(sim: Simulation, e: Entity): void {
  addCurrentAtomic(sim.world, e, {
    atomicId: HARVEST_ATOMIC,
    duration: 8,
    effect: { kind: 'idle' },
    targetEntity: null,
    targetTile: null,
  });
}

function engage(sim: Simulation): void {
  combatSystem(sim.world, ctxOf(sim));
}

describe('engage ladder - the post rung sits above the busy rung', () => {
  /** A tower whose only worker slot is the fighting class, so `towerPostFor` binds a soldier assigned to it. */
  function towerContent(): ContentSet {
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
            workers: [{ jobType: SOLDIER, count: 1 }],
            footprint: { blocked: [{ dx: 0, dy: 0 }], door: { dx: 2, dy: 0 } },
          },
        ],
      }),
    );
  }

  /** A soldier posted to a tower but standing away from it - entitled to the post, not yet holding it. */
  function soldierClimbingToPost(): { sim: Simulation; soldier: Entity } {
    const sim = new Simulation({ seed: 1, content: towerContent(), map: grassCellMap(12, 4) });
    const tower = sim.world.create();
    sim.world.add(tower, Position, { x: fx.fromInt(8), y: fx.fromInt(1) });
    sim.world.add(tower, Building, {
      ...standingHouse(sim.content, TOWER_TYPE, VIKING),
      built: ONE,
      level: 0,
    });
    sim.world.add(tower, Health, { hitpoints: 5000, max: 5000 });
    sim.world.add(tower, Owner, { player: P0 });
    const soldier = personAt(sim, 2, 1, SOLDIER, { owner: P0, mode: MILITARY_MODE.ATTACK });
    sim.world.add(soldier, JobAssignment, { workplace: tower });
    sim.world.add(soldier, Engagement, { repathAt: sim.tick });
    return { sim, soldier };
  }

  it("entitles a posted soldier to its own player's tower of another tribe", () => {
    const { sim, soldier } = soldierClimbingToPost();
    const tower = sim.world.get(soldier, JobAssignment).workplace;
    retribeHouse(sim.content, sim.world.mut(tower, Building), FRANK);

    expect(towerPostFor(sim.world, ctxOf(sim), soldier)).toBe(tower);
  });

  it('releases the engagement of a soldier still walking to its post, even mid-atomic', () => {
    const { sim, soldier } = soldierClimbingToPost();
    startAtomic(sim, soldier);

    engage(sim);

    expect(sim.world.has(soldier, Engagement)).toBe(false);
  });
});
