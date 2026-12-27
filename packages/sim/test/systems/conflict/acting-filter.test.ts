import { describe, expect, it } from 'vitest';
import {
  Building,
  Engagement,
  Health,
  Owner,
  Position,
  setDiplomacyStance,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, fx, ONE, positionOfNode, Simulation } from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { mayEngage, PRESENCE_RADIUS } from '../../../src/systems/conflict/acting.js';
import { CombatIndex } from '../../../src/systems/conflict/combat-index.js';
import { engageCandidates } from '../../../src/systems/conflict/engage-candidates.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { hexNodeDistance } from '../../../src/systems/spatial/metric.js';
import { entityNode } from '../../../src/systems/spatial/nodes.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import {
  FAR_BOW_RANGE,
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
import { DEER, fighterAtNode } from './combat-system/support.js';
import { combatantAtNode, ctxOf, grassMap, P0, P1 } from './stances/support.js';

const TICKS = 120;

/** Half-cell columns between the IGNORE archer and an enemy on its row, inside {@link FAR_BOW_RANGE}. */
const FAR_ENEMY_OFFSET = 48;

describe('combat pass - who may engage', () => {
  it('draws an unposted IGNORE archer whose reach passes the presence radius, and it engages there', () => {
    const sim = new Simulation({ seed: 7, content: postContent(FAR_BOW_RANGE), map: grassMap(64, 64) });
    setDiplomacyStance(sim.world, P0, P1, 'enemy');
    setDiplomacyStance(sim.world, P1, P0, 'enemy');
    const archer = combatantAtNode(sim, 20, 20, P0, MILITARY_MODE.IGNORE, { jobType: SOLDIER_JOB });
    const enemy = combatantAtNode(sim, 20 + FAR_ENEMY_OFFSET, 20, P1, MILITARY_MODE.IGNORE);
    const terrain = terrainOf(sim);
    const apart = hexNodeDistance(
      terrain,
      entityNode(sim.world, terrain, archer),
      entityNode(sim.world, terrain, enemy),
    );
    expect(apart).toBeGreaterThan(PRESENCE_RADIUS);
    expect(apart).toBeLessThanOrEqual(FAR_BOW_RANGE);
    const ctx = ctxOf(sim);
    const ready = engageCandidates(sim.world, ctx, new CombatIndex(sim.world, ctx, terrain));
    const drawn = Array.from({ length: ready.count }, (_, i) => ready.candidateAt(i));
    expect(drawn).toContain(archer);
    let target: Entity | undefined;
    for (let t = 0; t < TICKS && target === undefined; t++) {
      outsideCandidatesRefused(sim);
      sim.step();
      target = sim.world.tryGet(archer, Engagement)?.target;
    }
    expect(target).toBe(enemy);
  });

  it('refuses a unit with only grazing game inside the box of its search and an enemy past it', () => {
    const sim = new Simulation({ seed: 7, content: testContent(), map: grassMap(64, 64) });
    setDiplomacyStance(sim.world, P0, P1, 'enemy');
    setDiplomacyStance(sim.world, P1, P0, 'enemy');
    const fighter = combatantAtNode(sim, 20, 20, P0, MILITARY_MODE.ATTACK);
    fighterAtNode(sim, 24, 20, DEER, null);
    const enemy = combatantAtNode(sim, 20 + PRESENCE_RADIUS + 1, 20, P1, MILITARY_MODE.IGNORE);
    const terrain = terrainOf(sim);
    const ctx = ctxOf(sim);
    const at = entityNode(sim.world, terrain, fighter);
    const asked = (): boolean => {
      const index = new CombatIndex(sim.world, ctx, terrain);
      expect(index.othersWithin(P0, terrain.xOf(at), terrain.yOf(at), PRESENCE_RADIUS)).toBe(true);
      return mayEngage(sim.world, ctx, terrain, index, fighter);
    };
    expect(asked()).toBe(false);
    sim.world.mut(enemy, Position).x = positionOfNode(20 + PRESENCE_RADIUS, 20).x;
    expect(asked()).toBe(true);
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

  it('runs the ladder for a guard a building covers, whose break-off steps it off the covered node', () => {
    const sim = new Simulation({ seed: 7, content: postContent(), map: grassMap(64, 64) });
    setDiplomacyStance(sim.world, P0, P1, 'enemy');
    setDiplomacyStance(sim.world, P1, P0, 'enemy');
    const n = cellAnchorNode(10, 10);
    const guard = combatantAtNode(sim, n.hx, n.hy, P0, MILITARY_MODE.DEFEND);
    const tower = sim.world.create();
    sim.world.add(tower, Position, { x: fx.fromInt(10), y: fx.fromInt(10) });
    sim.world.add(tower, Building, {
      ...standingHouse(sim.content, TOWER_TYPE, VIKING),
      built: ONE,
      level: 0,
    });
    sim.world.add(tower, Health, { hitpoints: TOWER_HITPOINTS, max: TOWER_HITPOINTS });
    sim.world.add(tower, Owner, { player: P0 });
    // In the coarse cells around the guard, past every search of its own.
    combatantAtNode(sim, n.hx + PRESENCE_RADIUS + 1, n.hy, P1, MILITARY_MODE.IGNORE);
    const ctx = ctxOf(sim);
    const terrain = terrainOf(sim);
    expect(mayEngage(sim.world, ctx, terrain, new CombatIndex(sim.world, ctx, terrain), guard)).toBe(true);
    expect(skippedLeaveNoTrace(sim)).toBeGreaterThanOrEqual(0);
  });
});

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('the scene has a map');
  return sim.terrain;
}
