import { HOUSE_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  AssistantRecruit,
  AttackOrder,
  aiControlEntity,
  Building,
  type ComputerModuleEnables,
  ComputerStrategy,
  computerModuleEnables,
  Engagement,
  endPeace,
  type MilitaryPlan,
  type MilitaryPosture,
  MoveGoal,
  MusterPlan,
  Owner,
  PlayerOrder,
  Settler,
  Stance,
  setDiplomacyStance,
  setHouseBehaviour,
  TrainingOrder,
  WaveMarch,
} from '../../../src/components/index.js';
import { CommandQueue } from '../../../src/core/command-queue.js';
import type { Command } from '../../../src/core/commands/index.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  EventBuffer,
  exportSaveGame,
  parseSaveGame,
  Rng,
  replay,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../src/index.js';
import { cellAnchorNode, cellOfAnchorNode } from '../../../src/nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../src/nav/terrain/index.js';
import {
  AI_PROFILES,
  ARMY_CAP_SOLDIERS,
  ASSAULT_RING_RADIUS_NODES,
  campaignTarget,
  LATE_WAVE,
  militaryModule,
  OPENING_WAVE,
  RALLY_HOLD_RADIUS_NODES,
  rallyAt,
  selectPosture,
  TOWER_POST_STRENGTH,
  takeCensus,
  WAVE_GATHER_TICKS,
  WAVE_MIN_SOLDIERS,
  WAVE_RAMP_TICKS,
  waveBandAt,
  weaponMix,
} from '../../../src/systems/computer-player/index.js';
import { standsAtPost } from '../../../src/systems/conflict/tower-post.js';
import { dynamicBlockOverlay } from '../../../src/systems/footprint/index.js';
import type { SystemContext } from '../../../src/systems/index.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { interactionCell } from '../../../src/systems/settlers/targets/index.js';
import { manhattan } from '../../../src/systems/spatial/metric.js';
import { entityNode } from '../../../src/systems/spatial/nodes.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { placing } from '../../fixtures/buildings.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * The strategic AI's military module: the muster it keeps at its barracks door, the pseudo-random size a
 * wave grows to before it leaves there, and who it takes - armed men only, with the recruits still
 * waiting for a weapon left at home.
 */

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const GRASS = 0;
const WATER = 1;
const HQ_TYPE = 1;
const FARM_TYPE = 5;
const BARRACKS_TYPE = 12;
const STOCK_TYPE = 13;
const TOWER_TYPE = 15;
const FIST = 31;
const SPEARMAN = 32;
const BOWMAN = 40;
const CIVILIST = 6;

/** The seat's barracks - the muster point every case forms up around. */
const BARRACKS = { x: 30, y: 30 };
/** The enemy seat, far enough that no objective ever falls inside the seat's own muster ring. */
const FOE_HQ = { x: 110, y: 70 };
/** A full opening band, which satisfies any early draw: this many march as soon as they are formed up. */
const CERTAIN_WAVE = OPENING_WAVE.max;

/** A seed whose wave-size draw is the bottom of the band - a bare-minimum group marches. */
const EAGER_SEED = 7;
/** A seed whose draw is the top of the band - that same group is held for a full one. */
const PATIENT_SEED = 43;
/** Ticks enough for an archer spawned a few nodes from a tower to walk in and take its post. */
const POST_WALK_IN_TICKS = 200;
/** A seed drawing a size inside the band, for the cases that grow a muster up to its draw. */
const MIDDLE_SEED = 6;
/** The size {@link MIDDLE_SEED} draws. */
const HELD_WAVE = 8;

function aiSim(map: TerrainMap = grassNodeMap(128, 96)): Simulation {
  return new Simulation({ seed: 1, content: aiContent(), map });
}

function ctxOf(sim: Simulation, seed = EAGER_SEED, tick = 0): SystemContext {
  return {
    content: aiContent(),
    rng: new Rng(seed),
    names: new PersonalNames(1, []),
    tick,
    events: new EventBuffer(),
    commands: new CommandQueue(),
    ...(sim.terrain !== undefined ? { terrain: sim.terrain } : {}),
  };
}

function terrainOf(sim: Simulation): TerrainGraph {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('setup: the fixture map builds no terrain graph');
  return terrain;
}

function place(sim: Simulation, buildingType: number, at: { x: number; y: number }, owner = SEAT): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.x,
    y: at.y,
    owner,
  });
  sim.step();
}

/** Standing settlers of one class, spread two nodes apart so no two share a node. */
function spawn(
  sim: Simulation,
  count: number,
  at: { x: number; y: number },
  jobType = SPEARMAN,
  owner = SEAT,
): Entity[] {
  return spawnAt(
    sim,
    Array.from({ length: count }, (_, i) => ({ x: at.x + 2 * (i % 8), y: at.y + 2 * Math.floor(i / 8) })),
    jobType,
    owner,
  );
}

/** Settlers packed into the hold ring of `at`, so all of them count as one body formed up there. */
function pack(sim: Simulation, count: number, at: { x: number; y: number }, jobType = SPEARMAN): Entity[] {
  const spots: { x: number; y: number }[] = [];
  for (let r = 0; r <= RALLY_HOLD_RADIUS_NODES && spots.length < count; r++) {
    for (let dy = -r; dy <= r && spots.length < count; dy++) {
      const dx = r - Math.abs(dy);
      spots.push({ x: at.x + dx, y: at.y + dy });
      if (dx !== 0 && spots.length < count) spots.push({ x: at.x - dx, y: at.y + dy });
    }
  }
  return spawnAt(sim, spots, jobType, SEAT);
}

function spawnAt(
  sim: Simulation,
  spots: readonly { x: number; y: number }[],
  jobType: number,
  owner: number,
): Entity[] {
  const before = new Set(sim.world.query(Settler));
  for (const { x, y } of spots) {
    sim.enqueueSetup({ kind: 'spawnSettler', jobType, x, y, tribe: VIKING, owner });
  }
  sim.step();
  const spawned = [...sim.world.query(Settler)].filter((e) => !before.has(e));
  // Already in the ATTACK stance the muster holds its men in, so the cases see only the walks it orders.
  for (const entity of spawned) sim.enqueueSetup({ kind: 'setStance', entity, mode: MILITARY_MODE.ATTACK });
  sim.step();
  return spawned;
}

function buildingOfType(sim: Simulation, buildingType: number, owner: number): Entity {
  for (const e of sim.world.query(Building, Owner)) {
    const b = sim.world.get(e, Building);
    if (b.buildingType === buildingType && sim.world.get(e, Owner).player === owner) return e;
  }
  throw new Error(`setup: building ${buildingType} of player ${owner} missing`);
}

/** The barracks door the module measures its muster from, as a node and as coordinates to spawn around. */
function rallyOf(sim: Simulation): { node: NodeId; x: number; y: number } {
  const terrain = terrainOf(sim);
  const node = interactionCell(sim.world, ctxOf(sim), terrain, buildingOfType(sim, BARRACKS_TYPE, SEAT));
  return { node, ...terrain.coordsOf(node) };
}

/** The campaign's orders: the enlistment every fresh fighter gets first (`ai-shared/defence.test.ts`)
 *  is filtered out, so a case reads the muster alone. */
function run(sim: Simulation, seed = EAGER_SEED, tick = 0): Command[] {
  return [...militaryModule.run(sim.world, ctxOf(sim, seed, tick), SEAT)].filter(
    (c) => c.kind !== 'setRegeneration',
  );
}

/** Every walk the module orders. The recall and the march are both attack-moves - a man crossing contested
 *  ground can answer what shoots at him either way - so where they lead is what tells them apart. */
/** Every attack-move of `commands`, a group's members one by one. */
function walks(commands: readonly Command[]): { entity: Entity; x: number; y: number }[] {
  return commands.flatMap((c) => {
    if (c.kind === 'attackMoveUnit') return [{ entity: c.entity, x: c.x, y: c.y }];
    return c.kind === 'attackMoveUnitGroup' ? c.members.map(({ entity, x, y }) => ({ entity, x, y })) : [];
  });
}

/** The men `commands` walk to their own spot in the ring of `radius` around `centre` - a body spreads out,
 *  so no destination is the centre node itself for everyone. */
function walksInto(
  sim: Simulation,
  commands: readonly Command[],
  centre: { x: number; y: number },
  radius: number,
): Entity[] {
  const terrain = terrainOf(sim);
  const node = terrain.nodeAtClamped(centre.x, centre.y);
  return walks(commands)
    .filter((d) => manhattan(terrain, terrain.nodeAtClamped(d.x, d.y), node) <= radius)
    .map((d) => d.entity);
}

/** The men `commands` call in to the hold ring the seat's whole army is gathered into. */
function gatheringAt(sim: Simulation, commands: readonly Command[], rally: { x: number; y: number }): number {
  const terrain = terrainOf(sim);
  const ctx = ctxOf(sim);
  const { ready, awaitingWeapon } = takeCensus(sim.world, ctx, SEAT);
  const door = terrain.nodeAtClamped(rally.x, rally.y);
  const { holdRadius } = rallyAt(sim.world, ctx, terrain, door, [...ready, ...awaitingWeapon]);
  return walksInto(sim, commands, rally, holdRadius).length;
}

/** The men `commands` send in on `target`: each onto his own spot in the ring around its door, or out
 *  to the gathering point of the wave marching on it. */
function assaulting(sim: Simulation, commands: readonly Command[], target: Entity): Entity[] {
  const terrain = terrainOf(sim);
  const door = terrain.coordsOf(interactionCell(sim.world, ctxOf(sim), terrain, target));
  const march = sim.world.tryGet(buildingOfType(sim, BARRACKS_TYPE, SEAT), WaveMarch);
  const wave = march?.target === target ? new Set(march.men) : new Set<Entity>();
  const gathering = walks(commands).flatMap((d) => (wave.has(d.entity) ? [d.entity] : []));
  return [...new Set([...walksInto(sim, commands, door, ASSAULT_RING_RADIUS_NODES), ...gathering])];
}

/** Give the seat a decided strategy holding `plan` and `posture`, as its strategy step would. */
function holdPosture(sim: Simulation, plan: MilitaryPlan, posture: MilitaryPosture): void {
  let carrier = aiControlEntity(sim.world, SEAT);
  if (carrier === null) {
    carrier = sim.world.create();
    sim.world.add(carrier, AiControl, {
      player: SEAT,
      computerEnabled: true,
      modules: computerModuleEnables(),
      mapAiEnabled: true,
      difficulty: 'hard',
    });
  }
  const military = {
    ...selectPosture(plan, NO_POSTURE_INPUTS, null),
    posture,
    plan,
    decidedAt: 0,
    challenger: null,
  };
  const economy = { archetype: 'standard' as const, sides: [], evidence: [], decidedAt: 0 };
  sim.world.add(carrier, ComputerStrategy, { economy, military });
}

const NO_POSTURE_INPUTS = {
  ownPoints: 0,
  ownMen: 0,
  targetOwner: null,
  targetOverSea: false,
  targetPoints: null,
  strongestPoints: null,
  threatInTicks: null,
  underAttack: false,
  raidTargetKnown: false,
  holdAimed: false,
};

function stanceModes(commands: readonly Command[]): number[] {
  return commands.flatMap((c) => (c.kind === 'setStance' ? [c.mode] : []));
}

/** A map split by a full-height water column at `waterX`: the two banks are separate walkable
 *  components, so nothing on the far one is reachable. */
function splitNodeMap(width: number, height: number, waterX: number): TerrainMap {
  const typeIds = new Array<number>(width * height).fill(GRASS);
  for (let y = 0; y < height; y++) typeIds[y * width + waterX] = WATER;
  return { resolution: 'half-cell', width, height, typeIds };
}

describe('military module - the muster', () => {
  it('leaves soldiers already formed up at the barracks alone', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    pack(sim, 3, { x: rally.x, y: rally.y });

    // Already in the ATTACK stance the muster wants, so the settlement stays defended while they wait.
    expect(run(sim)).toEqual([]);
  });

  it('calls an idle soldier inside the settlement in to the barracks door', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const [stray] = spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y });
    if (stray === undefined) throw new Error('setup: no soldier');

    const commands = run(sim);
    expect(walks(commands)).toHaveLength(1);
    expect(gatheringAt(sim, commands, rally)).toBe(1);
    expect(commands.some((c) => c.kind === 'attackMoveUnit' && c.entity === stray)).toBe(true);
  });

  it('calls each man in onto a standing place of his own, clear of the door and the men formed up', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const formed = pack(sim, 3, { x: rally.x, y: rally.y + 2 });
    const strays = spawn(sim, 20, { x: rally.x + 3 * RALLY_HOLD_RADIUS_NODES, y: rally.y });

    const terrain = terrainOf(sim);
    const destinations = walks(run(sim)).map((w) => terrain.nodeAtClamped(w.x, w.y));
    expect(destinations).toHaveLength(strays.length);
    expect(new Set(destinations).size).toBe(destinations.length);
    expect(destinations).not.toContain(rally.node);
    for (const e of formed) expect(destinations).not.toContain(entityNode(sim.world, terrain, e));
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    expect(destinations.filter((node) => blocked.has(node))).toEqual([]);
    // One visual cell apart: every place is a cell's centre node.
    for (const node of destinations) {
      const { x, y } = terrain.coordsOf(node);
      const { cx, cy } = cellOfAnchorNode(x, y);
      expect(Number.isInteger(cx) && cellAnchorNode(cx, cy).hx === x).toBe(true);
    }
  });

  it('leaves a soldier on an errand the recall would throw away', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const [drilling] = spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y });
    if (drilling === undefined) throw new Error('setup: no soldier');
    // A recall strips a drill order (orders/movement.ts), so the muster must not issue one.
    sim.world.add(drilling, TrainingOrder, {
      house: buildingOfType(sim, BARRACKS_TYPE, SEAT),
      drillTicksLeft: 100,
      enrolled: 0,
      seated: true,
    });

    expect(run(sim)).toEqual([]);
  });

  it('leaves a soldier already walking somewhere to finish first', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const [stray] = spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y });
    if (stray === undefined) throw new Error('setup: no soldier');
    sim.enqueueSetup({ kind: 'moveUnit', entity: stray, x: rally.x + 20, y: rally.y + 20 });
    sim.step();

    expect(run(sim)).toEqual([]);
  });

  it('does nothing at all for a seat with no barracks', () => {
    const sim = aiSim();
    place(sim, HQ_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    spawn(sim, CERTAIN_WAVE, { x: BARRACKS.x + 1, y: BARRACKS.y + 1 });

    expect(run(sim)).toEqual([]);
  });

  it('sorts the seat by weapon in hand, and passes over men already in a fight', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    spawn(sim, 2, { x: rally.x, y: rally.y + 1 }, BOWMAN);
    spawn(sim, 3, { x: rally.x, y: rally.y + 3 }, SPEARMAN);
    const [waiting, fists] = spawn(sim, 2, { x: rally.x, y: rally.y + 5 }, FIST);
    spawn(sim, 4, { x: rally.x, y: rally.y + 7 }, CIVILIST); // not fighters
    const [busy] = spawn(sim, 1, { x: rally.x, y: rally.y + 9 }, SPEARMAN);
    if (waiting === undefined || fists === undefined || busy === undefined) {
      throw new Error('setup: no soldier');
    }
    // A booking says a weapon is on its way to this one; nobody is arming the other.
    sim.world.add(waiting, AssistantRecruit, {
      intent: 'trainSword',
      armed: false,
      barracks: buildingOfType(sim, BARRACKS_TYPE, SEAT),
    });
    sim.world.add(busy, Engagement, { repathAt: 0 });

    const ctx = ctxOf(sim);
    const army = takeCensus(sim.world, ctx, SEAT);

    expect(army.awaitingWeapon).toEqual([waiting]);
    expect(army.ready).toContain(fists); // it is his fists or nothing - he goes in
    expect(army.ready).not.toContain(waiting);
    expect(army.ready).not.toContain(busy);

    const mix = weaponMix(sim.world, ctx, army.ready);
    expect(mix.ranged).toBe(2); // the two bowmen
    expect(mix.melee).toBe(4); // three spearmen and the fist fighter, who has no reach to keep
  });

  it('keeps a recruit still waiting for his weapon at home while the wave leaves', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    const rally = rallyOf(sim);
    pack(sim, WAVE_MIN_SOLDIERS, rally);
    const [waiting] = spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y });
    if (waiting === undefined) throw new Error('setup: no recruit');
    sim.world.add(waiting, AssistantRecruit, {
      intent: 'trainSword',
      armed: false,
      barracks: buildingOfType(sim, BARRACKS_TYPE, SEAT),
    });
    sim.enqueueSetup({ kind: 'setJob', entity: waiting, jobType: FIST });
    sim.step();

    // The armed men march; he is called in to the barracks to be armed.
    const commands = run(sim);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(commands.some((c) => c.kind === 'attackMoveUnit' && c.entity === waiting)).toBe(true);
    expect(gatheringAt(sim, commands, rally)).toBe(1);
  });
});

describe('military module - the campaign', () => {
  /** A seat with a barracks and `count` standing soldiers spread over its settlement, and an enemy seat
   *  with a headquarters. The row spread puts most of them outside the rally ring. */
  function armedSim(count: number, jobType = SPEARMAN): Simulation {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    const rally = rallyOf(sim);
    spawn(sim, count, { x: rally.x, y: rally.y + 1 }, jobType);
    return sim;
  }

  /** The same seat with `count` soldiers already formed up at the barracks door - a band ready to leave. */
  function bandSim(count: number, jobType = SPEARMAN): Simulation {
    const sim = armedSim(0);
    pack(sim, count, rallyOf(sim), jobType);
    return sim;
  }

  function seatBand(sim: Simulation): Entity[] {
    return [...sim.world.query(Settler, Owner)].filter((e) => sim.world.get(e, Owner).player === SEAT);
  }

  it('sends the formed band in on the enemy seat, each man onto his own spot around its door', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);

    // The whole pause happened at home, so the wave leaves in one order - and it leaves under an
    // attack-move rather than a focus on the house, which would walk it past everything in between.
    const commands = run(sim);
    expect(assaulting(sim, commands, foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(walks(commands)).toHaveLength(WAVE_MIN_SOLDIERS); // nobody recalled
    expect(commands.some((c) => c.kind === 'attackUnit')).toBe(false);
  });

  it('keeps every wave at home through a lobby peace, and sends it the decision the peace ends', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const PEACE_END = 60_000;
    sim.enqueueSetup({ kind: 'setPeaceTime', untilTick: PEACE_END, players: [SEAT, FOE] });
    sim.step();
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);

    expect(assaulting(sim, run(sim, EAGER_SEED, PEACE_END - 1), foeHq)).toEqual([]);
    expect(sim.world.has(buildingOfType(sim, BARRACKS_TYPE, SEAT), MusterPlan)).toBe(false);
    // What the peace system does at the head of the deadline tick, without stepping the whole peace.
    endPeace(sim.world);
    // The band is still the opening one, since the growth counts from the end of the peace.
    expect(assaulting(sim, run(sim, EAGER_SEED, PEACE_END), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('keeps the first wave at home until its difficulty lets it march, easy longer than medium', () => {
    for (const difficulty of ['medium', 'easy'] as const) {
      const sim = bandSim(WAVE_MIN_SOLDIERS);
      sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true, difficulty });
      sim.step();
      const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
      const firstWave = AI_PROFILES[difficulty].army.firstWaveFromTick;

      expect(assaulting(sim, run(sim, EAGER_SEED, firstWave - 1), foeHq)).toEqual([]);
      expect(assaulting(sim, run(sim, EAGER_SEED, firstWave), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
    }
    expect(AI_PROFILES.easy.army.firstWaveFromTick).toBeGreaterThan(
      AI_PROFILES.medium.army.firstWaveFromTick,
    );
    expect(AI_PROFILES.hard.army.firstWaveFromTick).toBe(0);
  });

  it('spreads the wave over the ring instead of walking it onto one node', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const goals = new Set(walks(run(sim)).map((d) => `${d.x},${d.y}`));

    expect(goals.size).toBeGreaterThan(1);
  });

  it('holds the band at its own door until the muster reaches the size this wave was drawn to', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const rally = rallyOf(sim);

    // The size is drawn once and held, so a band short of it stays home decision after decision instead of
    // leaving the moment a fresh draw comes up small - which is how a seat ends up trickling out fives.
    expect(run(sim, MIDDLE_SEED)).toEqual([]);
    for (let i = 0; i < 20; i++) expect(run(sim, EAGER_SEED)).toEqual([]);

    // And once the muster is the size this wave was drawn to, it goes in as one body.
    pack(sim, HELD_WAVE - WAVE_MIN_SOLDIERS, { x: rally.x + 2, y: rally.y + 2 });
    expect(assaulting(sim, run(sim), buildingOfType(sim, HQ_TYPE, FOE))).toHaveLength(HELD_WAVE);
  });

  it('draws a fresh size for the wave after the one that just left', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const rally = rallyOf(sim);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);

    expect(run(sim, MIDDLE_SEED)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true); // the wave being gathered
    pack(sim, HELD_WAVE - WAVE_MIN_SOLDIERS, { x: rally.x + 2, y: rally.y + 2 });
    run(sim);

    expect(sim.world.has(barracks, MusterPlan)).toBe(false);
  });

  it('marches with what it has once the gathering window is up', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);

    expect(run(sim, PATIENT_SEED)).toEqual([]);
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS - 1)).toEqual([]);

    // The window is absolute: keyed on reinforcements, a seat that keeps drafting would gather for the rest
    // of the game and never attack at all.
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('holds a formed wave at the door while the enemy outnumbers the army, and sends it from parity', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // The most fighters the enemy may field before the army is outnumbered: as many as its own.
    const tolerated = WAVE_MIN_SOLDIERS;
    const [fallen] = spawn(sim, tolerated + 1, { x: FOE_HQ.x - 20, y: FOE_HQ.y }, SPEARMAN, FOE);
    if (fallen === undefined) throw new Error('setup: no enemy fighter');

    // Not even a spent gathering window sends the band: it waits at the door with its plan kept.
    expect(assaulting(sim, run(sim, PATIENT_SEED), foeHq)).toEqual([]);
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);

    // One enemy fighter fewer and the armies match: the band goes in.
    sim.world.destroy(fallen);
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('sends no wave while its posture defends or prepares, whatever the odds', () => {
    for (const posture of ['defend', 'prepare'] as const) {
      const sim = bandSim(WAVE_MIN_SOLDIERS);
      holdPosture(sim, 'aggressive', posture);
      const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
      run(sim, PATIENT_SEED);
      expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toEqual([]);
    }
  });

  it('sends a band an aggressive plan finds strong enough and a balanced or defensive one holds', () => {
    // The enemy fields one man more than the band, all armed alike: short of parity, within the
    // aggressive edge.
    const outnumbered = (plan: 'aggressive' | 'balanced' | 'defensive') => {
      const sim = bandSim(WAVE_MIN_SOLDIERS);
      spawn(sim, WAVE_MIN_SOLDIERS + 1, { x: FOE_HQ.x - 20, y: FOE_HQ.y }, SPEARMAN, FOE);
      // After the setup steps, so the strategy step never reviews it.
      holdPosture(sim, plan, 'attack');
      const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
      // The first decision draws the wave; the band then waits out its window.
      run(sim, PATIENT_SEED);
      return assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq).length;
    };
    expect(outnumbered('aggressive')).toBe(WAVE_MIN_SOLDIERS);
    expect(outnumbered('balanced')).toBe(0);
    expect(outnumbered('defensive')).toBe(0);
  });

  it('weighs each fighter holding an enemy tower post as several men, so the band waits for a bigger army', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // One archer walked into a tower beside a few men on foot: fewer heads than the band, more strength.
    place(sim, TOWER_TYPE, { x: FOE_HQ.x - 30, y: FOE_HQ.y }, FOE);
    const tower = buildingOfType(sim, TOWER_TYPE, FOE);
    const [archer] = spawn(sim, 1, { x: FOE_HQ.x - 26, y: FOE_HQ.y }, BOWMAN, FOE);
    if (archer === undefined) throw new Error('setup: no enemy archer');
    sim.enqueueSetup({ kind: 'assignWorker', entity: archer, building: tower, jobPriority: [BOWMAN] });
    for (let i = 0; i < POST_WALK_IN_TICKS; i++) sim.step();
    expect(standsAtPost(sim.world, archer)).toBe(tower);
    const onFoot = WAVE_MIN_SOLDIERS - TOWER_POST_STRENGTH + 1;
    expect(onFoot + 1).toBeLessThan(WAVE_MIN_SOLDIERS); // a head count would send the band
    const [fallen] = spawn(sim, onFoot, { x: FOE_HQ.x - 20, y: FOE_HQ.y }, SPEARMAN, FOE);
    if (fallen === undefined) throw new Error('setup: no enemy fighter');
    expect(assaulting(sim, run(sim, PATIENT_SEED), foeHq)).toEqual([]);
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toEqual([]);

    // One man on foot fewer and the post plus the rest match the band: the wave marches.
    sim.world.destroy(fallen);
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it("weighs the seat's own tower garrison with the band, so its defence never benches the wave", () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const rally = rallyOf(sim);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    const tolerated = WAVE_MIN_SOLDIERS;
    spawn(sim, tolerated + 1, { x: FOE_HQ.x - 20, y: FOE_HQ.y }, SPEARMAN, FOE);
    expect(assaulting(sim, run(sim, PATIENT_SEED), foeHq)).toEqual([]);

    // Two archers walled into a tower leave the band but not the army: the army now matches the foe.
    place(sim, TOWER_TYPE, { x: rally.x - 30, y: rally.y }, SEAT);
    const tower = buildingOfType(sim, TOWER_TYPE, SEAT);
    for (const archer of spawn(sim, 2, { x: rally.x - 26, y: rally.y }, BOWMAN)) {
      sim.enqueueSetup({ kind: 'assignWorker', entity: archer, building: tower, jobPriority: [BOWMAN] });
    }
    sim.step();
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('marches on the window even while the seat keeps drafting', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const rally = rallyOf(sim);

    // Reinforcements must not postpone the wave: a seat that keeps raising men would otherwise gather for
    // the rest of the game and never attack at all.
    for (let joined = 0; joined * 600 < WAVE_GATHER_TICKS; joined++) {
      expect(run(sim, PATIENT_SEED, joined * 600)).toEqual([]);
      pack(sim, 1, { x: rally.x + joined, y: rally.y + 2 });
    }

    expect(
      assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), buildingOfType(sim, HQ_TYPE, FOE)),
    ).not.toEqual([]);
  });

  it('drops the plan when the door falls under a wave, so the next band is not sent by a spent window', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    const [lost] = seatBand(sim);
    if (lost === undefined) throw new Error('setup: no soldier');
    expect(run(sim, PATIENT_SEED)).toEqual([]);

    sim.world.destroy(lost);
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(false);

    // The band raised after the loss gathers its own window rather than inheriting the dead wave's.
    pack(sim, 1, { x: rallyOf(sim).x, y: rallyOf(sim).y + 2 });
    const raised = 2 * WAVE_GATHER_TICKS;
    expect(run(sim, PATIENT_SEED, raised)).toEqual([]);
    expect(run(sim, PATIENT_SEED, raised + WAVE_GATHER_TICKS - 1)).toEqual([]);
    expect(run(sim, PATIENT_SEED, raised + WAVE_GATHER_TICKS)).not.toEqual([]);
  });

  it('keeps the wave through a lull with no band at all, so the window is not restarted', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    expect(run(sim, PATIENT_SEED)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);

    // A raid at the gates hands the offensive nobody (`military/index.ts`). Restarting the window on every
    // such decision would keep a seat raided more often than the window from ever attacking.
    for (const e of seatBand(sim)) sim.world.destroy(e);
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS / 2)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);

    // The band raised after the lull marches on the window drawn before it.
    pack(sim, WAVE_MIN_SOLDIERS, rallyOf(sim));
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS - 1)).toEqual([]);
    expect(
      assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), buildingOfType(sim, HQ_TYPE, FOE)),
    ).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('keeps the plan while a man of the band is off on an errand, retiring it only for a loss', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    const [errand] = seatBand(sim);
    if (errand === undefined) throw new Error('setup: no soldier');
    expect(run(sim, PATIENT_SEED)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);

    // A drill sits him out for a decision: four at the door, five in the army. Retiring the plan here would
    // hand the next decision a fresh draw, and an eager one marches the band at the minimum.
    sim.world.add(errand, TrainingOrder, { house: barracks, drillTicksLeft: 100, enrolled: 0, seated: true });
    expect(run(sim, EAGER_SEED)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);
    sim.world.remove(errand, TrainingOrder);
    expect(run(sim, EAGER_SEED)).toEqual([]); // still the patient draw, not a fresh eager one
  });

  it('gives up the wave while the campaign has no objective to march on', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    expect(run(sim, PATIENT_SEED)).toEqual([]);

    sim.world.destroy(buildingOfType(sim, HQ_TYPE, FOE));
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS)).toEqual([]);
    expect(sim.world.has(barracks, MusterPlan)).toBe(false);

    // A seat the enemy left nothing to attack gathers afresh once there is somewhere to go, rather than
    // spending the wait on the objective it never had.
    const rebuilt = 2 * WAVE_GATHER_TICKS;
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    expect(run(sim, PATIENT_SEED, rebuilt)).toEqual([]);
    expect(run(sim, PATIENT_SEED, rebuilt + WAVE_GATHER_TICKS - 1)).toEqual([]);
    expect(run(sim, PATIENT_SEED, rebuilt + WAVE_GATHER_TICKS)).not.toEqual([]);
  });

  it('turns a defending man to attack for the march', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    for (const e of seatBand(sim)) sim.world.add(e, Stance, { mode: MILITARY_MODE.DEFEND, anchorCell: null });

    const commands = run(sim);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(stanceModes(commands)).toEqual(new Array(WAVE_MIN_SOLDIERS).fill(MILITARY_MODE.ATTACK));
  });

  it('leaves a man on an errand out of the wave rather than marching him off it', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS + 1);
    const [drilling] = seatBand(sim);
    if (drilling === undefined) throw new Error('setup: no soldier');
    // A walk order clears a drill or an equip run, so a man the recall refuses to walk six nodes must not
    // be sent the whole way to the enemy either - and the wave must be measured without him.
    sim.world.add(drilling, TrainingOrder, {
      house: buildingOfType(sim, BARRACKS_TYPE, SEAT),
      drillTicksLeft: 100,
      enrolled: 0,
      seated: true,
    });

    const commands = run(sim);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(commands.some((c) => 'entity' in c && c.entity === drilling)).toBe(false);
  });

  it('sends a band that already stands on enemy ground at the objective, never home for it', () => {
    const sim = armedSim(0);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // The wave that took the last objective, standing where it fell and nearer the next one than home -
    // but out of sight of it, so they are the module's to order rather than already engaged.
    spawn(sim, WAVE_MIN_SOLDIERS, { x: FOE_HQ.x - 30, y: FOE_HQ.y });

    // A muster still short of its draw must not walk them back across the ground they hold; they go in.
    const commands = run(sim, PATIENT_SEED);
    expect(assaulting(sim, commands, foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(walks(commands)).toHaveLength(WAVE_MIN_SOLDIERS); // nobody recalled
  });

  it('calls survivors too few to be a wave home rather than feeding them to the objective', () => {
    const sim = armedSim(0);
    const rally = rallyOf(sim);
    const [survivor] = spawn(sim, WAVE_MIN_SOLDIERS - 1, { x: FOE_HQ.x - 30, y: FOE_HQ.y });
    if (survivor === undefined) throw new Error('setup: no soldier');

    // Forward of the halfway mark, but a handful is not a wave: the size floor is about who the seat
    // sends anywhere, not about where the last fight happened to leave them.
    const commands = run(sim, PATIENT_SEED);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toEqual([]);
    expect(gatheringAt(sim, commands, rally)).toBe(WAVE_MIN_SOLDIERS - 1);
  });

  it('leaves a man it cannot walk to the objective out of the march', () => {
    const sim = aiSim(splitNodeMap(128, 96, 64));
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, { x: 50, y: 70 }, FOE); // the barracks' own bank
    // Manhattan-nearer the enemy seat than the barracks, but across the water from both.
    spawn(sim, WAVE_MIN_SOLDIERS, { x: 70, y: 70 });

    // A walk aimed over the water would never route: he would be re-issued the same dead order every
    // decision, so he is neither marched nor called in.
    expect(run(sim)).toEqual([]);
  });

  it('calls the stragglers in and sends nobody while the muster is short', () => {
    const sim = armedSim(WAVE_MIN_SOLDIERS - 1);
    const rally = rallyOf(sim);

    const commands = run(sim);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toEqual([]);
    expect(walks(commands).length).toBeGreaterThan(0);
    expect(gatheringAt(sim, commands, rally)).toBe(walks(commands).length);
  });

  it('varies the wave: the same band leaves in one game and waits in another', () => {
    const foeHqOf = (sim: Simulation): Entity => buildingOfType(sim, HQ_TYPE, FOE);
    const eager = bandSim(WAVE_MIN_SOLDIERS);
    const patient = bandSim(WAVE_MIN_SOLDIERS);

    expect(assaulting(eager, run(eager, EAGER_SEED), foeHqOf(eager))).toHaveLength(WAVE_MIN_SOLDIERS);
    expect(assaulting(patient, run(patient, PATIENT_SEED), foeHqOf(patient))).toEqual([]);

    // A full band satisfies the top of the band, so it leaves whatever the draw.
    const full = bandSim(CERTAIN_WAVE);
    expect(assaulting(full, run(full, PATIENT_SEED), foeHqOf(full))).toHaveLength(CERTAIN_WAVE);
  });

  it('grows the wave band from the opening raid into the late assault over the ramp, then holds it', () => {
    expect(waveBandAt(0)).toEqual(OPENING_WAVE);
    const halfway = waveBandAt(WAVE_RAMP_TICKS / 2);
    expect(halfway.min).toBe(OPENING_WAVE.min + Math.floor((LATE_WAVE.min - OPENING_WAVE.min) / 2));
    expect(halfway.max).toBe(OPENING_WAVE.max + Math.floor((LATE_WAVE.max - OPENING_WAVE.max) / 2));
    expect(waveBandAt(WAVE_RAMP_TICKS)).toEqual(LATE_WAVE);
    expect(waveBandAt(2 * WAVE_RAMP_TICKS)).toEqual(LATE_WAVE);
  });

  it('holds a late wave past its window until the whole army, short of the floor, stands at the door', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    const rally = rallyOf(sim);
    const [straggler] = spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 4, y: rally.y });
    if (straggler === undefined) throw new Error('setup: no straggler');

    // Late in the game the floor is far above this seat's army, so the window alone no longer sends the
    // band: an opening-sized raid is what the ramp exists to retire.
    expect(assaulting(sim, run(sim, EAGER_SEED, WAVE_RAMP_TICKS), foeHq)).toEqual([]);
    expect(assaulting(sim, run(sim, EAGER_SEED, WAVE_RAMP_TICKS + WAVE_GATHER_TICKS), foeHq)).toEqual([]);

    // Everyone the seat has is the most it can gather, so that goes in once the window is up.
    sim.world.destroy(straggler);
    pack(sim, 1, { x: rally.x + 2, y: rally.y + 2 });
    expect(assaulting(sim, run(sim, EAGER_SEED, WAVE_RAMP_TICKS + WAVE_GATHER_TICKS), foeHq)).toHaveLength(
      WAVE_MIN_SOLDIERS + 1,
    );
  });

  /** Ground between the two settlements nearer the foe's door than the seat's own, clear of the foe's men,
   *  where a body of forward men stands in rows of {@link FORWARD_ROW}. */
  const FORWARD = { x: 56, y: 70 };
  const FORWARD_ROW = 15;
  /** The far corner the rival's army stands in: out of reach of the forward ground, so nobody there is
   *  in a fight when the wave is judged. */
  const FOE_CAMP = { x: 96, y: 4 };

  /** Where the rest of a capped army stands scattered, in rows of eight: outside the hold ring even a
   *  band of the cap is gathered into, and nearer home than the objective. */
  const SCATTERED = { x: 2, y: 56 };

  /** A seat at the {@link ARMY_CAP_SOLDIERS} against a rival far stronger than its whole army, so parity
   *  alone would hold the band for good: `WAVE_MIN_SOLDIERS` formed at the door and the rest of the army
   *  scattered over the settlement, walking in. */
  function cappedSim(): { sim: Simulation; scattered: Entity[]; rally: { x: number; y: number } } {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const rally = rallyOf(sim);
    spawn(sim, ARMY_CAP_SOLDIERS + 2 * WAVE_MIN_SOLDIERS, FOE_CAMP, SPEARMAN, FOE);
    expect(run(sim, PATIENT_SEED, WAVE_GATHER_TICKS)).toEqual([]);
    const scattered = spawn(sim, ARMY_CAP_SOLDIERS - WAVE_MIN_SOLDIERS, SCATTERED);
    return { sim, scattered, rally };
  }

  it('sends the whole army in one wave once it reaches the hard cap, whatever the draw or the odds', () => {
    const { sim, scattered, rally } = cappedSim();
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // The cap counts every live fighter, and the door calls the scattered men in rather than sending the
    // few that stand at it: an army leaves whole, never in the bands that form up between decisions.
    const held = run(sim, PATIENT_SEED, WAVE_GATHER_TICKS);
    expect(assaulting(sim, held, foeHq)).toEqual([]);
    expect(gatheringAt(sim, held, rally)).toBe(scattered.length);
    expect(sim.world.has(barracks, MusterPlan)).toBe(true);

    // Nobody left walking in, the whole army goes in, whatever the odds: the men standing forward of the
    // door, nearer the objective than home, press on with the wave rather than walk back to form up.
    for (const e of scattered) sim.world.destroy(e);
    spawnAt(
      sim,
      scattered.map((_, i) => ({
        x: FORWARD.x + 2 * (i % FORWARD_ROW),
        y: FORWARD.y + 2 * Math.floor(i / FORWARD_ROW),
      })),
      SPEARMAN,
      SEAT,
    );
    expect(seatBand(sim)).toHaveLength(ARMY_CAP_SOLDIERS);
    const wave = run(sim, PATIENT_SEED, WAVE_GATHER_TICKS);
    expect(walks(wave)).toHaveLength(ARMY_CAP_SOLDIERS);
    // Every man ordered out, none called in: the band at the door on its first leg, the rest onto the ring.
    expect(assaulting(sim, wave, foeHq)).toHaveLength(ARMY_CAP_SOLDIERS);
    expect(sim.world.has(barracks, MusterPlan)).toBe(false);
  });

  it('does not hold a capped army past the gather window for men who never walk in', () => {
    const { sim } = cappedSim();
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_GATHER_TICKS), foeHq)).toEqual([]);
    expect(assaulting(sim, run(sim, PATIENT_SEED, 2 * WAVE_GATHER_TICKS), foeHq)).toHaveLength(
      WAVE_MIN_SOLDIERS,
    );
  });

  it('draws the wave again once the band it was drawn from has grown past the held size', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    const rally = rallyOf(sim);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // An opening draw, held on the barracks from the first sight of the band.
    expect(run(sim, PATIENT_SEED)).toEqual([]);
    expect(sim.world.get(barracks, MusterPlan).waveSize).toBe(CERTAIN_WAVE);

    // Late in the game the band at the door outgrows that draw, but not the late band's floor, and one
    // more man is still walking in: the held opening size would send the band, the redrawn one holds it.
    pack(sim, HELD_WAVE + 2 - WAVE_MIN_SOLDIERS, { x: rally.x - 2, y: rally.y });
    spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y });
    expect(assaulting(sim, run(sim, PATIENT_SEED, WAVE_RAMP_TICKS), foeHq)).toEqual([]);
    const redrawn = sim.world.get(barracks, MusterPlan);
    expect(redrawn.waveSize).toBeGreaterThanOrEqual(LATE_WAVE.min);
    expect(redrawn.drawnAt).toBe(0); // the window it started, not a new one
  });

  it('does not wait for a man who can never reach the door before sending a late wave', () => {
    const sim = aiSim(splitNodeMap(128, 96, 64));
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, { x: 50, y: 70 }, FOE); // the barracks' own bank
    const rally = rallyOf(sim);
    pack(sim, WAVE_MIN_SOLDIERS, rally);
    spawn(sim, 1, { x: 90, y: 30 }); // across the water: he counts in the army but can never form up
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);

    expect(assaulting(sim, run(sim, EAGER_SEED, WAVE_RAMP_TICKS), foeHq)).toEqual([]);
    expect(assaulting(sim, run(sim, EAGER_SEED, WAVE_RAMP_TICKS + WAVE_GATHER_TICKS), foeHq)).toHaveLength(
      WAVE_MIN_SOLDIERS,
    );
  });

  it('never marches a shooting line while the seat still owns somebody to lead it', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS, BOWMAN);
    const rally = rallyOf(sim);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    // The one spearman is still walking in, so the seat HAS a front rank - it just is not formed up yet.
    spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES + 2, y: rally.y }, SPEARMAN);
    expect(assaulting(sim, run(sim), foeHq)).toEqual([]);

    // And once one of them stands with the band, the band goes in.
    spawn(sim, 1, { x: rally.x + RALLY_HOLD_RADIUS_NODES - 1, y: rally.y }, SPEARMAN);
    expect(assaulting(sim, run(sim), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS + 1);
  });

  it('sends an all-archer army rather than benching it for a swordsman it will never own', () => {
    // Nobody in the whole army fights in reach, so the melee core is waived: holding out for a front
    // rank the seat cannot raise would bench its army for the rest of the game.
    const sim = bandSim(CERTAIN_WAVE, BOWMAN);
    expect(assaulting(sim, run(sim), buildingOfType(sim, HQ_TYPE, FOE))).toHaveLength(CERTAIN_WAVE);
  });

  it('walks a lone survivor home instead of sending him at the enemy', () => {
    const sim = armedSim(0);
    const rally = rallyOf(sim);
    const [survivor] = spawn(sim, 1, { x: rally.x + 20, y: rally.y }); // still nearer his own door
    if (survivor === undefined) throw new Error('setup: no soldier');

    // One man is no wave: he comes back to the barracks, where the army waits on the attack so it meets
    // whatever comes to the door.
    const commands = run(sim);
    expect(assaulting(sim, commands, buildingOfType(sim, HQ_TYPE, FOE))).toEqual([]);
    expect(walks(commands)).toHaveLength(1);
    expect(gatheringAt(sim, commands, rally)).toBe(1);
    expect(commands.some((c) => c.kind === 'attackMoveUnit' && c.entity === survivor)).toBe(true);
    expect(stanceModes(commands)).toEqual([]); // already ATTACK - nothing to restate
  });

  it('gathers the next rank into a wave of its own instead of trickling it out behind the first', () => {
    const sim = armedSim(0);
    const rally = rallyOf(sim);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    pack(sim, WAVE_MIN_SOLDIERS - 1, rally); // one short of a wave of their own
    // The wave that just left is walking its march out, so the muster is not the seat's to re-order. The
    // goal rides along with the order, which retires the tick its walk is done.
    const objective = interactionCell(sim.world, ctxOf(sim), terrainOf(sim), foeHq);
    for (const e of spawn(sim, WAVE_MIN_SOLDIERS, { x: rally.x + 40, y: rally.y })) {
      sim.world.add(e, MoveGoal, { cell: objective });
      sim.world.add(e, PlayerOrder, { attackMove: { goal: objective, resume: false, blockedUntil: 0 } });
    }

    // Too few to leave, and the men already out are no help to them: they hold the door.
    expect(run(sim)).toEqual([]);
    pack(sim, 1, { x: rally.x, y: rally.y + 2 });
    expect(assaulting(sim, run(sim), foeHq)).toHaveLength(WAVE_MIN_SOLDIERS);
  });

  it('leaves a fighter already chasing its focus alone', () => {
    const sim = bandSim(WAVE_MIN_SOLDIERS);
    const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
    for (const e of sim.world.query(Settler, Owner)) {
      if (sim.world.get(e, Owner).player === SEAT) sim.world.add(e, AttackOrder, { target: foeHq });
    }
    expect(run(sim)).toEqual([]);
  });

  it('leaves a soldier mid-march alone rather than turning his stance on the road', () => {
    const sim = armedSim(0);
    const rally = rallyOf(sim);
    const [walker] = spawn(sim, 1, { x: rally.x + 40, y: rally.y });
    if (walker === undefined) throw new Error('setup: no soldier');
    sim.world.add(walker, Stance, { mode: MILITARY_MODE.DEFEND, anchorCell: null });
    sim.world.add(walker, MoveGoal, { cell: terrainOf(sim).nodeAtClamped(rally.x, rally.y) });

    // He is travelling, so the drive will not re-route him - and flipping his stance alone would drop him
    // to ATTACK on the road, where he picks his own fight and leaves the census.
    expect(run(sim, PATIENT_SEED)).toEqual([]);
  });

  it('calls everyone home when there is nothing left to march on', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const [survivor] = spawn(sim, 1, { x: rally.x + 60, y: rally.y });
    if (survivor === undefined) throw new Error('setup: no soldier');

    const commands = run(sim);
    expect(walks(commands)).toHaveLength(1);
    expect(gatheringAt(sim, commands, rally)).toBe(1);
    expect(commands.some((c) => c.kind === 'attackMoveUnit' && c.entity === survivor)).toBe(true);
  });
});

describe('military module - the objective', () => {
  function targetOf(sim: Simulation): Entity | null {
    return campaignTarget(sim.world, ctxOf(sim), terrainOf(sim), SEAT, rallyOf(sim).node);
  }

  it('falls back to another standing enemy building, then to enemy people', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, FARM_TYPE, { x: 60, y: 30 }, FOE); // no hitpoints in this content - nothing to strike
    place(sim, STOCK_TYPE, { x: 80, y: 30 }, FOE);

    const store = buildingOfType(sim, STOCK_TYPE, FOE);
    expect(targetOf(sim)).toBe(store);

    // With the store gone, the seat marches on the enemy's people.
    sim.world.destroy(store);
    const [villager] = spawn(sim, 1, { x: 70, y: 40 }, CIVILIST, FOE);
    expect(targetOf(sim)).toBe(villager);
  });

  it('marches past a house a map script made indestructible to one it can raze', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    place(sim, STOCK_TYPE, { x: 80, y: 30 }, FOE);
    const seat = buildingOfType(sim, HQ_TYPE, FOE);
    setHouseBehaviour(sim.world, seat, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);

    expect(targetOf(sim)).toBe(buildingOfType(sim, STOCK_TYPE, FOE));
    setHouseBehaviour(sim.world, seat, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, false);
    expect(targetOf(sim)).toBe(seat);
  });

  it('ignores an enemy it cannot walk to', () => {
    const sim = aiSim(splitNodeMap(128, 96, 64));
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE); // the far bank

    expect(targetOf(sim)).toBeNull();
  });

  it('never marches on an ally: a non-enemy stance strips the seat of objectives', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, FOE_HQ, FOE);
    setDiplomacyStance(sim.world, SEAT, FOE, 'friend');

    expect(targetOf(sim)).toBeNull();

    // Back at war, the same seat is a war aim again - the objective obeys the same directed stance
    // the CombatSystem engages on, so a wave never marches on an order the fight would refuse.
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    expect(targetOf(sim)).toBe(buildingOfType(sim, HQ_TYPE, FOE));
  });

  it('marches on the enemy seat over a closer tower and an even closer barn', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    place(sim, STOCK_TYPE, { x: rally.x + 20, y: rally.y }, FOE);
    place(sim, TOWER_TYPE, { x: rally.x + 40, y: rally.y }, FOE);
    place(sim, HQ_TYPE, FOE_HQ, FOE);

    // The tiers are the CombatSystem's own siege priority: seat, then towers, then the rest.
    expect(targetOf(sim)).toBe(buildingOfType(sim, HQ_TYPE, FOE));
    sim.world.destroy(buildingOfType(sim, HQ_TYPE, FOE));
    expect(targetOf(sim)).toBe(buildingOfType(sim, TOWER_TYPE, FOE));
  });

  it('marches on an enemy construction site when nothing of his is finished', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const before = new Set(sim.world.query(Building));
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      x: FOE_HQ.x,
      y: FOE_HQ.y,
      owner: FOE,
      underConstruction: true,
    });
    sim.step();
    const site = [...sim.world.query(Building)].find((e) => !before.has(e));
    if (site === undefined) throw new Error('setup: the enemy building site was refused');

    // A site holds a live pool from its first hitpoint and can be razed, so denying the expansion is a
    // war aim like any other building.
    expect(targetOf(sim)).toBe(site);

    // It is tiered by what it is being built into, so a nearer headquarters foundation outranks the
    // finished seat behind it - one blow denies the expansion, and the real seat is next.
    place(sim, HQ_TYPE, { x: FOE_HQ.x + 10, y: FOE_HQ.y }, FOE);
    expect(targetOf(sim)).toBe(site);
  });

  it('never marches on its own settlement', () => {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    place(sim, HQ_TYPE, { x: 40, y: 40 });

    expect(targetOf(sim)).toBeNull();
  });
});

// These drive the real tick schedule for a full march, so they share the CPU with the whole suite - the
// explicit timeout keeps a loaded machine from flaking them (the convention in computer-player-modules).
describe('military module - the live seat', { timeout: 60_000 }, () => {
  /** Ticks to watch a wave: the seat calls its men in to the barracks door, holds them there for the size
   *  it drew or the patience window, and marches them the whole way from there. */
  const MARCH_TICKS = 4000;
  /** Long enough for several decisions: an enabled seat calls its band in on its first one. */
  const OFF_WATCH_TICKS = 400;
  /** A band cheap enough to run the whole schedule twice for the replay case. */
  const WAR_BAND = 12;

  /** An AI-driven seat with a barracks and a wave, and an enemy seat within marching reach. */
  function warSim(modules?: Partial<ComputerModuleEnables>): Simulation {
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    place(sim, HQ_TYPE, { x: rally.x + 40, y: rally.y + 20 }, FOE);
    spawn(sim, WAR_BAND, { x: rally.x, y: rally.y + 1 });
    sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true, ...(modules ? { modules } : {}) });
    return sim;
  }

  /** How close the seat's nearest fighter has come to `target`, in half-cell nodes. */
  function closestApproach(sim: Simulation, target: Entity): number {
    const terrain = terrainOf(sim);
    const door = interactionCell(sim.world, ctxOf(sim), terrain, target);
    let best = Number.POSITIVE_INFINITY;
    for (const e of sim.world.query(Settler, Owner)) {
      if (sim.world.get(e, Owner).player !== SEAT) continue;
      best = Math.min(best, manhattan(terrain, entityNode(sim.world, terrain, e), door));
    }
    return best;
  }

  /** One live war, run once and shared by the cases that only read it. */
  let war: { sim: Simulation; foeHq: Entity; start: number } | undefined;
  function liveWar(): { sim: Simulation; foeHq: Entity; start: number } {
    if (war === undefined) {
      const sim = warSim();
      const foeHq = buildingOfType(sim, HQ_TYPE, FOE);
      const start = closestApproach(sim, foeHq);
      sim.run(MARCH_TICKS);
      war = { sim, foeHq, start };
    }
    return war;
  }

  it('sends the wave through the real tick schedule, and it closes on the enemy seat', () => {
    const { sim, foeHq, start } = liveWar();

    // The band walks under attack-moves, never under a focus on the house - which would resolve ahead of
    // its own sight and carry it past everything in between.
    expect(sim.commands.log.some((c) => c.command.kind === 'attackMoveUnit')).toBe(true);
    expect(sim.commands.log.some((c) => c.command.kind === 'attackUnit')).toBe(false);
    expect(start).toBeGreaterThan(ASSAULT_RING_RADIUS_NODES);
    expect(closestApproach(sim, foeHq)).toBeLessThanOrEqual(ASSAULT_RING_RADIUS_NODES);

    // And they are fighting the house rather than standing beside it: the march carries no focus, so the
    // siege is theirs to acquire by sight once they arrive.
    const besieging = [...sim.world.query(Settler, Owner)].filter(
      (e) => sim.world.get(e, Owner).player === SEAT && sim.world.has(e, Engagement),
    );
    expect(besieging.length).toBeGreaterThan(0);
  });

  it('carries the wave being gathered through a save', () => {
    const sim = warSim();
    const barracks = buildingOfType(sim, BARRACKS_TYPE, SEAT);
    while (!sim.world.has(barracks, MusterPlan)) {
      if (sim.tick > MARCH_TICKS) throw new Error('setup: no wave was ever drawn');
      sim.step();
    }

    const bytes = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(bytes)), {
      content: aiContent(),
      map: grassNodeMap(128, 96),
    });
    expect(restored.hashState()).toBe(sim.hashState());
    expect(serializeSaveGame(exportSaveGame(restored))).toBe(bytes);
  });

  it('lets a band called in to the door stand still once it has formed up', () => {
    // More men than the door's smallest hold ring has room for, walking in from beyond the ring the band
    // itself is given, with no enemy to march on: the seat only gathers. A ring that cannot hold the
    // band pushes its last men out, and every decision calls them in again.
    const BAND = 100;
    const SPAWN_DISTANCE = 4 * RALLY_HOLD_RADIUS_NODES;
    const SETTLE_TICKS = 2000;
    const WATCH_TICKS = 2000;
    const sim = aiSim();
    place(sim, BARRACKS_TYPE, BARRACKS);
    const rally = rallyOf(sim);
    const band = spawn(sim, BAND, { x: rally.x + SPAWN_DISTANCE, y: rally.y });
    // The premise: a band this size gets a ring the nearest man still stands beyond.
    expect(rallyAt(sim.world, ctxOf(sim), terrainOf(sim), rally.node, band).holdRadius).toBeLessThan(
      SPAWN_DISTANCE,
    );
    sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true });
    sim.run(SETTLE_TICKS);
    const calledIn = new Set(
      sim.commands.log.flatMap((c) => (c.command.kind === 'attackMoveUnit' ? [c.command.entity] : [])),
    );
    expect(calledIn.size).toBe(BAND);

    const settledAt = sim.commands.log.length;
    sim.run(WATCH_TICKS);
    const recalls = sim.commands.log.slice(settledAt).filter((c) => c.command.kind === 'attackMoveUnit');
    expect(recalls).toEqual([]);
    const terrain = terrainOf(sim);
    const { holdRadius } = rallyAt(sim.world, ctxOf(sim), terrain, rally.node, band);
    const outside = band.filter(
      (e) => manhattan(terrain, entityNode(sim.world, terrain, e), rally.node) > holdRadius,
    );
    expect(outside).toEqual([]);
  });

  it('stays out of the war when the seat has its military module switched off', () => {
    const sim = warSim({ military: false });
    sim.run(OFF_WATCH_TICKS);
    expect(sim.commands.log.some((c) => c.command.kind === 'attackMoveUnit')).toBe(false);
  });

  it('replays the live war log, re-issued marches included, to the same state', () => {
    const live = liveWar().sim;

    const replayed = replay({
      content: aiContent(),
      seed: 1,
      map: grassNodeMap(128, 96),
      log: live.commands.log,
      untilTick: live.tick, // the setup steps count too, so replay to the live run's own clock
    });
    expect(replayed.hashState()).toBe(live.hashState());
  });
});
