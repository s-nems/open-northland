import { describe, expect, it } from 'vitest';
import {
  AiControl,
  aiControlEntity,
  ComputerIntel,
  FOG_MODE,
  mapBriefOf,
  NEVER_SEEN,
  Settler,
  zoneOfNode,
} from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import { anchorNodeOf } from '../../../../../src/systems/ai-shared/node-geometry.js';
import { ownedBuildings, ownedSettlers } from '../../../../../src/systems/ai-shared/seat-roster.js';
import {
  believedEnemyBuildings,
  believedFighterStrength,
  COMPUTER_DECISION_INTERVAL_TICKS,
  FORCE_PEAK_HALF_LIFE_TICKS,
  INTEL_DECISION_PHASE,
  INTEL_EVERY_DECISIONS,
  intelDue,
  LAND_FORCES_HALF_LIFE_TICKS,
  moduleBeatDue,
  POSTURE_REVIEW_EVERY_DECISIONS,
  peakFighterPoints,
  rememberedLandPoints,
  SCOUT_LOSS_MEMORY_TICKS,
  scoutLossZones,
  UNSEEN_ARMY_GROWTH_LIMIT,
  updateComputerIntel,
} from '../../../../../src/systems/computer-player/index.js';
import { everyFighterPoints } from '../../../../../src/systems/computer-player/military/points.js';
import type { SystemContext } from '../../../../../src/systems/index.js';
import { removeSettlerSilently } from '../../../../../src/systems/lifecycle/death.js';
import { ownedFightersOf } from '../../../../../src/systems/movement/collision/owned-fighters.js';
import { cellOfNode } from '../../../../../src/systems/vision/gates.js';
import type { FogState } from '../../../../../src/systems/vision/state.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { placing } from '../../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../../fixtures/terrain.js';
import {
  BUILDER,
  ctxOf,
  HQ_X,
  HQ_Y,
  makeAiSeat,
  placeHq,
  SCOUT,
  SEAT,
  STOCK_TYPE,
  UNARMED,
  VIKING,
} from '../../support.js';

const MAP_W = 128;
const MAP_H = 64;
const OTHER = 1;
/** The other seat's start building, and a spot far from it for one raised after the scan. */
const OTHER_START = { x: 100, y: 40 };
const OTHER_LATER = { x: 100, y: 10 };
const SIGHT_RADIUS = 2;
const FIGHTERS = 3;

function intelSim(computerEnabled = true): Simulation {
  const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(MAP_W, MAP_H) });
  makeAiSeat(sim, SEAT);
  const carrier = aiControlEntity(sim.world, SEAT);
  if (carrier !== null) sim.world.mut(carrier, AiControl).computerEnabled = computerEnabled;
  placeHq(sim);
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: OTHER, tribes: [VIKING] });
  placeOther(sim, OTHER_START);
  sim.step();
  return sim;
}

function placeOther(sim: Simulation, at: { x: number; y: number }): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, STOCK_TYPE, VIKING),
    ...at,
    owner: OTHER,
  });
}

/** `count` unarmed fighters of `owner`'s in a row from `at`. */
function spawnFighters(sim: Simulation, owner: number, count: number, at: { x: number; y: number }): void {
  for (let i = 0; i < count; i++) {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: UNARMED,
      x: at.x + 2 * i,
      y: at.y,
      tribe: VIKING,
      owner,
    });
  }
  sim.step();
}

/** The other seat's newest building. */
function newestOther(sim: Simulation): Entity {
  const owned = ownedBuildings(sim.world, OTHER);
  const newest = owned[owned.length - 1];
  if (newest === undefined) throw new Error('setup: the other seat has no building');
  return newest;
}

/** The first tick from `after` on which the seat's intel pass runs. */
function intelTick(after: number): number {
  let tick = after;
  while (!intelDue(tick, SEAT)) tick++;
  return tick;
}

function observeAt(sim: Simulation, tick: number, fog?: FogState): void {
  const ctx: SystemContext = { ...ctxOf(sim, tick), content: sim.content, ...(fog ? { fog } : {}) };
  updateComputerIntel(sim.world, ctx, [SEAT]);
}

/** The sim's masks under a fog-of-war mode; the tests stamp and lower sight by hand and never step. */
function fogOfWar(sim: Simulation): FogState {
  const fog = sim.fog;
  if (fog === undefined) throw new Error('setup: a mapped sim has fog');
  fog.activeMode = FOG_MODE.CLASSIC_FOG_OF_WAR;
  return fog;
}

function lookAt(fog: FogState, sim: Simulation, e: Entity): void {
  const node = anchorNodeOf(sim.world, e);
  if (node === null) throw new Error('setup: building without a position');
  const { cx, cy } = cellOfNode(node.hx, node.hy);
  fog.stampSight(SEAT, cx, cy, SIGHT_RADIUS);
}

function lookAway(fog: FogState): void {
  fog.downgradeVisible(fog.visionGroupOf(SEAT));
}

const believed = (sim: Simulation): Entity[] => believedEnemyBuildings(sim.world, SEAT).map((b) => b.entity);

/** A sim with a building of the other seat raised after the scan, seen once and then out of sight. */
function seenThenFogged(): { sim: Simulation; fog: FogState; later: Entity; tick: number } {
  const sim = intelSim();
  placeOther(sim, OTHER_LATER);
  sim.step();
  const later = newestOther(sim);
  const fog = fogOfWar(sim);
  const first = intelTick(sim.tick);
  observeAt(sim, first, fog);
  expect(believed(sim)).not.toContain(later);
  lookAt(fog, sim, later);
  const tick = intelTick(first + 1);
  observeAt(sim, tick, fog);
  lookAway(fog);
  return { sim, fog, later, tick };
}

/** The seat's scout spawned at `at`, observed once there. */
function scoutObservedAt(sim: Simulation, at: { x: number; y: number }): { scout: Entity; tick: number } {
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: SCOUT, ...at, tribe: VIKING, owner: SEAT });
  sim.step();
  const scout = ownedSettlers(sim.world, SEAT).find((e) => sim.world.get(e, Settler).jobType === SCOUT);
  if (scout === undefined) throw new Error('setup: the seat has a scout');
  const tick = intelTick(sim.tick);
  observeAt(sim, tick);
  return { scout, tick };
}

describe('computer seat intel - lost scouts', () => {
  it('remembers the zone a scout was lost in for the loss memory', () => {
    const sim = intelSim();
    const { scout, tick } = scoutObservedAt(sim, OTHER_LATER);
    removeSettlerSilently(sim.world, scout);
    const next = intelTick(tick + 1);
    observeAt(sim, next);
    const brief = mapBriefOf(sim.world);
    if (brief === null) throw new Error('setup: the seat scanned the map');
    const lost = zoneOfNode(brief, OTHER_LATER.x, OTHER_LATER.y);
    expect(scoutLossZones(sim.world, SEAT, next, SCOUT_LOSS_MEMORY_TICKS)).toEqual([lost]);
    expect(scoutLossZones(sim.world, SEAT, next + SCOUT_LOSS_MEMORY_TICKS, SCOUT_LOSS_MEMORY_TICKS)).toEqual(
      [],
    );
  });

  it('records no loss for a scout who changed trade, nor for one lost in the settlement', () => {
    const sim = intelSim();
    const away = scoutObservedAt(sim, OTHER_LATER);
    sim.world.add(away.scout, Settler, { ...sim.world.get(away.scout, Settler), jobType: BUILDER });
    const home = scoutObservedAt(sim, { x: HQ_X - 4, y: HQ_Y });
    removeSettlerSilently(sim.world, home.scout);
    const next = intelTick(home.tick + 1);
    observeAt(sim, next);
    expect(scoutLossZones(sim.world, SEAT, next, SCOUT_LOSS_MEMORY_TICKS)).toEqual([]);
  });
});

describe('computer seat intel', () => {
  it('is refreshed once a round of decisions, on the decision before the posture review', () => {
    const round = INTEL_EVERY_DECISIONS * COMPUTER_DECISION_INTERVAL_TICKS;
    const refreshes: number[] = [];
    for (let tick = 0; tick < 2 * round; tick++) if (intelDue(tick, SEAT)) refreshes.push(tick);
    expect(refreshes).toHaveLength(2);
    for (const tick of refreshes) {
      const nextDecision = tick - INTEL_DECISION_PHASE + COMPUTER_DECISION_INTERVAL_TICKS;
      expect(moduleBeatDue(nextDecision, SEAT, POSTURE_REVIEW_EVERY_DECISIONS)).toBe(true);
    }
  });

  it('knows the start buildings of the other seats before seeing them', () => {
    const sim = intelSim();
    expect(believedEnemyBuildings(sim.world, SEAT)).toEqual([
      expect.objectContaining({ owner: OTHER, buildingType: STOCK_TYPE, seenAt: NEVER_SEEN }),
    ]);
  });

  it('remembers a building it saw after the building leaves its sight', () => {
    const { sim, fog, later, tick } = seenThenFogged();
    observeAt(sim, intelTick(tick + 1), fog);
    expect(believedEnemyBuildings(sim.world, SEAT).find((b) => b.entity === later)?.seenAt).toBe(tick);
  });

  it('forgets a building only once it sees the spot empty', () => {
    const { sim, fog, later, tick } = seenThenFogged();
    sim.world.destroy(later);
    const unseen = intelTick(tick + 1);
    observeAt(sim, unseen, fog);
    expect(believed(sim)).toContain(later);
    fog.stampSight(SEAT, OTHER_LATER.x >> 1, OTHER_LATER.y >> 1, SIGHT_RADIUS);
    observeAt(sim, intelTick(unseen + 1), fog);
    expect(believed(sim)).not.toContain(later);
  });

  it('sees every building and zone with the fog off', () => {
    const sim = intelSim();
    placeOther(sim, OTHER_LATER);
    const due = intelTick(sim.tick + 1);
    while (sim.tick <= due) sim.step();
    const later = newestOther(sim);
    expect(believed(sim)).toContain(later);
    const summary = sim.computerIntel(SEAT)?.summary;
    if (summary === undefined) throw new Error('the seat has no intel');
    expect(summary.zonesSeen).toBe(summary.zones);
    expect(summary.owners.map((o) => [o.owner, o.unseenBuildings])).toEqual([[OTHER, 0]]);
  });

  it('remembers the most fighters seen at once and lets the peak decay', () => {
    const sim = intelSim();
    for (let i = 0; i < FIGHTERS; i++) {
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: UNARMED,
        x: 90 + 2 * i,
        y: 30,
        tribe: VIKING,
        owner: OTHER,
      });
    }
    sim.step();
    const first = intelTick(sim.tick);
    observeAt(sim, first);
    for (const e of ownedFightersOf(sim.world, sim.content, OTHER).slice(1)) sim.world.destroy(e);
    observeAt(sim, intelTick(first + 1));
    expect(believedFighterStrength(sim.world, SEAT, OTHER, first)).toBe(FIGHTERS);
    expect(believedFighterStrength(sim.world, SEAT, OTHER, first + FORCE_PEAK_HALF_LIFE_TICKS)).toBe(
      FIGHTERS >> 1,
    );
    expect(
      believedFighterStrength(sim.world, SEAT, OTHER, first + 2 * FORCE_PEAK_HALF_LIFE_TICKS),
    ).toBeNull();
  });

  it('reads the most fighter points ever seen at once past a smaller sighting after the decay', () => {
    const sim = intelSim();
    spawnFighters(sim, OTHER, FIGHTERS, OTHER_START);
    const first = intelTick(sim.tick);
    observeAt(sim, first);
    const most = everyFighterPoints(sim.world, ctxOf(sim), OTHER);
    for (const e of ownedFightersOf(sim.world, sim.content, OTHER).slice(1)) sim.world.destroy(e);
    // Two halvings on, the one man left outweighs the faded peak and becomes the aged one.
    observeAt(sim, intelTick(first + 2 * FORCE_PEAK_HALF_LIFE_TICKS));
    expect(peakFighterPoints(sim.world, ctxOf(sim), SEAT, OTHER)).toBe(most);
  });

  it('remembers the most fighter points seen at once on a land after fewer stand there, fading with age', () => {
    const sim = intelSim();
    spawnFighters(sim, OTHER, FIGHTERS, OTHER_START);
    const first = intelTick(sim.tick);
    observeAt(sim, first);
    const most = everyFighterPoints(sim.world, ctxOf(sim), OTHER);
    for (const e of ownedFightersOf(sim.world, sim.content, OTHER).slice(1)) sim.world.destroy(e);
    const later = intelTick(first + 1);
    observeAt(sim, later);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: a mapped sim has terrain');
    const land = terrain.componentOf(terrain.nodeAt(OTHER_START.x, OTHER_START.y));
    expect(rememberedLandPoints(sim.world, SEAT, OTHER, land, later)).toBe(most);
    expect(rememberedLandPoints(sim.world, SEAT, OTHER, land, first + LAND_FORCES_HALF_LIFE_TICKS)).toBe(
      most >> 1,
    );
  });

  it("grows the most seen of an army as the seat's own grew since, within the growth limit", () => {
    const sim = intelSim();
    const own = { x: HQ_X, y: HQ_Y + 6 };
    spawnFighters(sim, SEAT, 1, own);
    spawnFighters(sim, OTHER, FIGHTERS, OTHER_START);
    observeAt(sim, intelTick(sim.tick));
    const most = everyFighterPoints(sim.world, ctxOf(sim), OTHER);
    const ownThen = everyFighterPoints(sim.world, ctxOf(sim), SEAT);
    const grown = (): number | null => peakFighterPoints(sim.world, ctxOf(sim), SEAT, OTHER);
    expect(grown()).toBe(most);
    spawnFighters(sim, SEAT, 1, own);
    const ownNow = everyFighterPoints(sim.world, ctxOf(sim), SEAT);
    expect(grown()).toBe(Math.floor((most * ownNow) / ownThen));
    spawnFighters(sim, SEAT, 2 * UNSEEN_ARMY_GROWTH_LIMIT, own);
    expect(grown()).toBe(most * UNSEEN_ARMY_GROWTH_LIMIT);
  });

  it('reads an army seen while the seat had no fighter as seen, once the seat has one', () => {
    const sim = intelSim();
    spawnFighters(sim, OTHER, FIGHTERS, OTHER_START);
    expect(everyFighterPoints(sim.world, ctxOf(sim), SEAT)).toBe(0);
    observeAt(sim, intelTick(sim.tick));
    const most = everyFighterPoints(sim.world, ctxOf(sim), OTHER);
    spawnFighters(sim, SEAT, 1, { x: HQ_X, y: HQ_Y + 6 });
    expect(peakFighterPoints(sim.world, ctxOf(sim), SEAT, OTHER)).toBe(most);
  });

  it('keeps no memory for a seat whose computer controller does not run', () => {
    const sim = intelSim(false);
    const due = intelTick(sim.tick);
    while (sim.tick <= due) sim.step();
    expect([...sim.world.query(ComputerIntel)]).toEqual([]);
  });

  it('survives a save and restore unchanged', () => {
    const sim = intelSim();
    const due = intelTick(sim.tick);
    while (sim.tick <= due) sim.step();
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no seat');
    const before = structuredClone(sim.world.get(carrier, ComputerIntel));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content: aiContent(),
      map: grassNodeMap(MAP_W, MAP_H),
    });
    const held = aiControlEntity(restored.world, SEAT);
    expect(held === null ? undefined : restored.world.get(held, ComputerIntel)).toEqual(before);
  });
});
