import { describe, expect, it } from 'vitest';
import {
  Building,
  Engagement,
  Health,
  MoveGoal,
  Owner,
  PlayerOrder,
  Position,
  Resting,
  Sheltering,
  Stance,
  Stranded,
  setDiplomacyStance,
  setSettlerJob,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, fx, ONE, positionOfNode, Simulation } from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { CombatIndex } from '../../../src/systems/conflict/combat-index.js';
import { engageCandidates } from '../../../src/systems/conflict/engage-candidates.js';
import { isManningPost, TOWER_RANGE_BONUS_NODES } from '../../../src/systems/conflict/tower-post.js';
import { attackMoveUnit } from '../../../src/systems/orders/index.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { entityNode } from '../../../src/systems/spatial/nodes.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import {
  FAR_BOW_RANGE,
  type FarAnswers,
  IN_REACH_MARGIN,
  outsideCandidatesRefused,
  POST_BOW_RANGE,
  postContent,
  SOLDIER_JOB,
  skippedLeaveNoTrace,
  TOWER_HITPOINTS,
  TOWER_TYPE,
  VIKING,
} from './acting-filter-support.js';
import { BEAR, BOAR, COW, DEER, fighterAtNode, HUNTER } from './combat-system/support.js';
import { cell, combatantAtNode, ctxOf, grassMap, P0, P1 } from './stances/support.js';

const TICKS = 120;
/** Long enough that the soldiers' walk up to their towers is the smaller part of the run. */
const POST_TICKS = 240;

/** Two warring villages that meet, a far quiet one, guards, a hunter and wildlife. */
function mixedScene(): Simulation {
  const sim = new Simulation({ seed: 7, content: testContent(), map: grassMap(64, 64) });
  setDiplomacyStance(sim.world, P0, P1, 'enemy');
  setDiplomacyStance(sim.world, P1, P0, 'enemy');
  for (let i = 0; i < 4; i++) {
    combatantAtNode(sim, 20 + 2 * i, 20, P0, MILITARY_MODE.ATTACK);
    combatantAtNode(sim, 20 + 2 * i, 24, P0, MILITARY_MODE.FLEE);
    combatantAtNode(sim, 44 + 2 * i, 20, P1, MILITARY_MODE.ATTACK);
    combatantAtNode(sim, 44 + 2 * i, 26, P1, MILITARY_MODE.IGNORE);
    // Far from any enemy: the filter should skip this village until the fight comes near.
    combatantAtNode(sim, 20 + 2 * i, 100, P0, MILITARY_MODE.FLEE);
    combatantAtNode(sim, 20 + 2 * i, 104, P0, MILITARY_MODE.ATTACK);
  }
  combatantAtNode(sim, 30, 104, P0, MILITARY_MODE.DEFEND); // on its own anchor
  const offAnchor = combatantAtNode(sim, 34, 104, P0, MILITARY_MODE.DEFEND);
  sim.world.mut(offAnchor, Stance).anchorCell = cell(sim, 10, 25);
  // A civilian walking to work past the enemy line, whom only a blow would turn.
  const walker = combatantAtNode(sim, 30, 40, P0, MILITARY_MODE.FLEE);
  sim.world.add(walker, MoveGoal, { cell: cell(sim, 30, 20) });
  const stranded = combatantAtNode(sim, 38, 104, P0, MILITARY_MODE.DEFEND);
  sim.world.add(stranded, Stranded, { retryAt: 0 });
  // A villager manning a shelter inside the enemy line, under a stance that would otherwise fight.
  const shelter = sim.world.create();
  sim.world.add(shelter, Position, positionOfNode(24, 22));
  const sheltered = combatantAtNode(sim, 24, 22, P1, MILITARY_MODE.DEFEND);
  sim.world.add(sheltered, Sheltering, { shelter });
  sim.world.add(sheltered, Resting, { at: shelter });
  combatantAtNode(sim, 100, 100, P1, MILITARY_MODE.IGNORE, { jobType: HUNTER });
  fighterAtNode(sim, 106, 100, DEER, null);
  fighterAtNode(sim, 100, 40, BEAR, null);
  fighterAtNode(sim, 60, 100, COW, null);
  fighterAtNode(sim, 64, 100, BOAR, null);
  return sim;
}

/** A P0 tower at visual cell (x, y) with a soldier sent to man it. */
function mannedTower(sim: Simulation, x: number, y: number): Entity {
  const tower = sim.world.create();
  sim.world.add(tower, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(tower, Building, { ...standingHouse(sim.content, TOWER_TYPE, VIKING), built: ONE, level: 0 });
  sim.world.add(tower, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
  sim.world.add(tower, Owner, { player: P0 });
  const n = cellAnchorNode(x - 2, y);
  const soldier = combatantAtNode(sim, n.hx, n.hy, P0, MILITARY_MODE.DEFEND, { jobType: SOLDIER_JOB });
  sim.enqueueSetup({ kind: 'assignWorker', entity: soldier, building: tower, jobPriority: [SOLDIER_JOB] });
  return soldier;
}

/** Order `e` to fight its way to visual cell (x, y). */
function marchTo(sim: Simulation, e: Entity, x: number, y: number): void {
  const n = cellAnchorNode(x, y);
  attackMoveUnit(sim.world, ctxOf(sim), { kind: 'attackMoveUnit', entity: e, x: n.hx, y: n.hy });
}

/** A manned tower an enemy column marches past bystanders toward, a quiet manned tower and a quiet march
 *  far off. */
function postsAndMarches(): { sim: Simulation; soldiers: readonly Entity[] } {
  const sim = new Simulation({ seed: 7, content: postContent(), map: grassMap(64, 64) });
  setDiplomacyStance(sim.world, P0, P1, 'enemy');
  setDiplomacyStance(sim.world, P1, P0, 'enemy');
  const soldiers = [mannedTower(sim, 20, 20), mannedTower(sim, 50, 50)];
  for (let i = 0; i < 3; i++) {
    const n = cellAnchorNode(45, 18 + 2 * i);
    marchTo(sim, combatantAtNode(sim, n.hx, n.hy, P1, MILITARY_MODE.ATTACK), 5, 18 + 2 * i);
  }
  // Bystanders beside the column's road, which it acquires on the walk.
  for (let i = 0; i < 2; i++) {
    const n = cellAnchorNode(36 + 2 * i, 26);
    combatantAtNode(sim, n.hx, n.hy, P0, MILITARY_MODE.IGNORE);
  }
  const far = cellAnchorNode(5, 58);
  marchTo(sim, combatantAtNode(sim, far.hx, far.hy, P0, MILITARY_MODE.DEFEND), 30, 58);
  return { sim, soldiers };
}

/** Whether `soldier` stands manning its post now: on the tower and still entitled to it. */
function onPost(sim: Simulation, soldier: Entity): boolean {
  return isManningPost(sim.world, ctxOf(sim), soldier);
}

/** Three quiet villagers far from the fight, whose readiness the run flips in place halfway through. */
function quietRecruits(sim: Simulation): () => void {
  const recruit = combatantAtNode(sim, 40, 110, P0, MILITARY_MODE.FLEE);
  const guard = combatantAtNode(sim, 44, 110, P0, MILITARY_MODE.DEFEND);
  const marcher = combatantAtNode(sim, 48, 110, P0, MILITARY_MODE.ATTACK);
  // A plain move order benches it; its long walk keeps the order alive until the attack-move is written.
  sim.world.add(marcher, PlayerOrder, {});
  sim.world.add(marcher, MoveGoal, { cell: cell(sim, 60, 10) });
  return () => {
    setSettlerJob(sim.world, recruit, HUNTER);
    sim.world.mut(guard, Stance).anchorCell = cell(sim, 10, 25);
    sim.world.mut(marcher, PlayerOrder).attackMove = {
      goal: cell(sim, 20, 50),
      resume: false,
      blockedUntil: 0,
    };
  };
}

describe('combat pass - who may engage', () => {
  it('draws every combatant the filter lets act among the candidates, and leaves the quiet ones out', () => {
    const sim = mixedScene();
    const stir = quietRecruits(sim);
    // Guards standing on their anchors are left out far from any stranger, until one is moved off its own.
    const settled = combatantAtNode(sim, 52, 110, P0, MILITARY_MODE.DEFEND);
    sim.world.mut(settled, Stance).anchorCell = entityNode(sim.world, terrainOf(sim), settled);
    const shoved = combatantAtNode(sim, 56, 110, P0, MILITARY_MODE.DEFEND);
    sim.world.mut(shoved, Stance).anchorCell = entityNode(sim.world, terrainOf(sim), shoved);
    let outside = 0;
    const far: FarAnswers = { acted: 0, refused: 0 };
    for (let t = 0; t < TICKS; t++) {
      if (t === TICKS / 2) {
        stir();
        sim.world.mut(shoved, Position).x = positionOfNode(60, 110).x;
      }
      outside += outsideCandidatesRefused(sim, far);
      sim.step();
      expect(sim.world.verifyCaches()).toEqual([]);
    }
    expect(outside).toBeGreaterThan(TICKS); // the quiet village and the grazing herd are never drawn
    expect(far.acted).toBeGreaterThan(0); // the far guards walking back to an anchor they are off
    expect(far.refused).toBe(0); // no candidate far from every stranger is drawn only to be refused
  });

  it('skips only combatants the engage ladder would leave untouched', () => {
    const sim = mixedScene();
    let skipped = 0;
    for (let t = 0; t < TICKS; t++) {
      skipped += skippedLeaveNoTrace(sim);
      sim.step();
    }
    expect(skipped).toBeGreaterThan(TICKS); // the quiet village and the grazing herd are skipped
  });

  it('gates a manned post and an attack-move by presence at the tower reach and sight', () => {
    expect(POST_BOW_RANGE + TOWER_RANGE_BONUS_NODES).toBeGreaterThan(18); // past the sight radius
    const { sim, soldiers } = postsAndMarches();
    let skipped = 0;
    let manned = 0;
    for (let t = 0; t < POST_TICKS; t++) {
      skipped += skippedLeaveNoTrace(sim);
      outsideCandidatesRefused(sim);
      sim.step();
      expect(sim.world.verifyCaches()).toEqual([]);
      for (const soldier of soldiers) if (onPost(sim, soldier)) manned++;
    }
    expect(manned).toBeGreaterThan(POST_TICKS); // both towers were held for most of the run
    expect(skipped).toBeGreaterThan(POST_TICKS); // the quiet post and the far march are skipped
  });

  it.each([POST_BOW_RANGE, FAR_BOW_RANGE])(
    'leaves a standing archer of reach %i out until an enemy enters that reach, then it engages',
    (reach) => {
      const sim = new Simulation({ seed: 7, content: postContent(reach), map: grassMap(64, 64) });
      setDiplomacyStance(sim.world, P0, P1, 'enemy');
      setDiplomacyStance(sim.world, P1, P0, 'enemy');
      const archer = combatantAtNode(sim, 20, 20, P0, MILITARY_MODE.ATTACK, { jobType: SOLDIER_JOB });
      combatantAtNode(sim, 20, 20 + 2 * FAR_BOW_RANGE, P1, MILITARY_MODE.IGNORE);
      const ctx = ctxOf(sim);
      const drawn = (): Entity[] => {
        const ready = engageCandidates(sim.world, ctx, new CombatIndex(sim.world, ctx, terrainOf(sim)));
        return Array.from({ length: ready.count }, (_, i) => ready.candidateAt(i));
      };
      expect(drawn()).not.toContain(archer);
      const enemy = combatantAtNode(sim, 20 + reach - IN_REACH_MARGIN, 20, P1, MILITARY_MODE.IGNORE);
      expect(drawn()).toContain(archer);
      let target: Entity | undefined;
      for (let t = 0; t < TICKS && target === undefined; t++) {
        outsideCandidatesRefused(sim);
        sim.step();
        expect(sim.world.verifyCaches()).toEqual([]);
        target = sim.world.tryGet(archer, Engagement)?.target;
      }
      expect(target).toBe(enemy);
    },
  );
});

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('the scene has a map');
  return sim.terrain;
}
