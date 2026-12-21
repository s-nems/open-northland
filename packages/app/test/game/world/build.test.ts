import { grassTerrain, VIKING } from '@open-northland/content/catalog/buildings';
import { JOB_BUILDER } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode, components, type Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { enqueuePlacements } from '@open-northland/world/game/world/build';
import { expect, it } from 'vitest';
import { createSceneWorld } from '../../../src/scenes/runtime.js';

const POOL = 9999;
const SCALE_PCT = 180;
/** A dwelling, and the share of its hit points a map starts it with. */
const HOME = 2;
const CONDITION = 30;
const OWN_POOL = 9000;

/** The authored fields of a viking home as the scene's content places it. */
const home = (sim: Simulation) => ({
  ...systems.placingHouse(sim.content, HOME, VIKING),
  stage: 0,
  typeId: HOME,
  tribe: VIKING,
});

it("gives a placed person the map's own hit points and drawn size, and another his people's", () => {
  const boss = cellAnchorNode(3, 3);
  const plain = cellAnchorNode(8, 8);
  const sim = createSceneWorld({
    seed: 1,
    terrain: grassTerrain(12, 12),
    build: (s) =>
      enqueuePlacements(s, [
        {
          kind: 'human',
          jobType: JOB_BUILDER,
          tribe: VIKING,
          x: boss.hx,
          y: boss.hy,
          owner: HUMAN_PLAYER,
          hitpoints: POOL,
          scalePct: SCALE_PCT,
          frostBlows: true,
        },
        { kind: 'human', jobType: JOB_BUILDER, tribe: VIKING, x: plain.hx, y: plain.hy, owner: HUMAN_PLAYER },
      ]),
  });
  sim.step();
  const people = [...sim.world.canonicalQuery(components.Settler)];
  expect(people.map((e) => sim.world.get(e, components.Health).max)).toEqual([POOL, systems.HUMAN_HITPOINTS]);
  expect(people.map((e) => sim.world.tryGet(e, components.VisualScale)?.pct)).toEqual([SCALE_PCT, undefined]);
  expect(people.map((e) => sim.world.has(e, components.FrostBlows))).toEqual([true, false]);
});

it("places a person of his seat's people, and one the map pins to his people as pinned", () => {
  const own = cellAnchorNode(3, 3);
  const named = cellAnchorNode(8, 8);
  const sim = createSceneWorld({
    seed: 1,
    terrain: grassTerrain(12, 12),
    build: (s) =>
      enqueuePlacements(s, [
        { kind: 'human', jobType: JOB_BUILDER, tribe: VIKING, x: own.hx, y: own.hy, owner: HUMAN_PLAYER },
        {
          kind: 'human',
          jobType: JOB_BUILDER,
          tribe: VIKING,
          pinned: true,
          x: named.hx,
          y: named.hy,
          owner: HUMAN_PLAYER,
        },
      ]),
  });
  sim.step();
  const people = [...sim.world.canonicalQuery(components.Settler)];
  expect(people.map((e) => sim.world.get(e, components.Settler).membership)).toEqual(['seat', undefined]);
});

it("starts a placed building at the map's condition, marked for its owner's builders to mend, and another full of its own pool, held to its tier", () => {
  const hurt = cellAnchorNode(3, 3);
  const whole = cellAnchorNode(9, 9);
  const sim = createSceneWorld({
    seed: 1,
    terrain: grassTerrain(14, 14),
    build: (s) =>
      enqueuePlacements(s, [
        {
          kind: 'building',
          ...home(s),
          x: hurt.hx,
          y: hurt.hy,
          owner: HUMAN_PLAYER,
          conditionPct: CONDITION,
        },
        {
          kind: 'building',
          ...home(s),
          x: whole.hx,
          y: whole.hy,
          owner: HUMAN_PLAYER,
          hitpoints: OWN_POOL,
          noUpgrade: true,
          noStockLimit: true,
        },
      ]),
  });
  sim.step();
  const homes = [...sim.world.canonicalQuery(components.Building)];
  const health = homes.map((e) => sim.world.get(e, components.Health));
  const max = health[0]?.max ?? 0;
  expect(max).toBeGreaterThan(0);
  expect(health.map(({ hitpoints }) => hitpoints)).toEqual([
    systems.conditionHitpoints(max, CONDITION),
    OWN_POOL,
  ]);
  expect(health[1]?.max).toBe(OWN_POOL);
  expect(homes.map((e) => sim.world.has(e, components.Damaged))).toEqual([true, false]);
  expect(homes.map((e) => sim.world.has(e, components.UpgradeLocked))).toEqual([false, true]);
  expect(homes.map((e) => sim.world.has(e, components.UnlimitedStock))).toEqual([false, true]);
});
