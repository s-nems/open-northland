import { describe, expect, it } from 'vitest';
import {
  AiControl,
  aiControlEntity,
  Building,
  type ComputerDifficulty,
  ComputerOperations,
  ComputerStrategy,
  computerModuleEnables,
  DefenceMode,
  type EconomicArchetype,
  FOG_MODE,
  type MilitaryPlan,
  type MilitaryPosture,
  OPERATION_KINDS,
  type OperationKind,
  Owner,
  Position,
  Settler,
  Stance,
  WaveMarch,
} from '../../../../../src/components/index.js';
import { CommandQueue } from '../../../../../src/core/command-queue.js';
import { PersonalNames } from '../../../../../src/core/personal-names.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  EventBuffer,
  exportSaveGame,
  parseSaveGame,
  Rng,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import { type HalfCellNode, nodeManhattan, positionOfNode } from '../../../../../src/nav/halfcell.js';
import type { TerrainGraph } from '../../../../../src/nav/terrain/index.js';
import {
  COMPUTER_DECISION_INTERVAL_TICKS,
  moduleBeatDue,
} from '../../../../../src/systems/ai-shared/cadence.js';
import { planSettlementDefence } from '../../../../../src/systems/ai-shared/military/settlement-defence.js';
import {
  militaryModule,
  RAID_BAND_MEN,
  RAID_LOOK_EVERY_DECISIONS,
  selectPosture,
} from '../../../../../src/systems/computer-player/index.js';
import {
  RAID_HOME_STANCE,
  RAID_STANCE,
} from '../../../../../src/systems/computer-player/military/operations/raid.js';
import {
  flankRoute,
  RAID_TOWER_CLEARANCE_NODES,
} from '../../../../../src/systems/computer-player/military/operations/raid-target.js';
import type { SystemContext } from '../../../../../src/systems/index.js';
import { interactionCell } from '../../../../../src/systems/settlers/targets/index.js';
import { cellOfNode } from '../../../../../src/systems/vision/gates.js';
import type { FogState } from '../../../../../src/systems/vision/state.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { placing } from '../../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../../fixtures/terrain.js';
import { type OperationView, seatOperationsOf } from './view.js';

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const HQ_TYPE = 1;
const HOME_TYPE = 2;
const BARRACKS_TYPE = 12;
const TOWER_TYPE = 15;
const COLLECTOR = 8;
const SPEARMAN = 32;
const BOWMAN = 40;
/** A seed whose first wave draw is small enough for the army a case packs at the door. */
const SEED = 7;

const BARRACKS = { x: 30, y: 30 };
const FOE_HQ = { x: 110, y: 70 };
/** A gatherer in the open, far from anything that defends him. */
const EXPOSED = { x: 90, y: 20 };
/** A tower, and a gatherer nearer the seat than {@link EXPOSED} but under it. */
const FOE_TOWER = { x: 70, y: 60 };
const GUARDED = { x: 68, y: 58 };
/** How many men the seat musters: a raid's band plus a wave's worth at home. */
const ARMY = 16;
/** Decision ticks a case steps through, one decision apart. */
const DECISION = COMPUTER_DECISION_INTERVAL_TICKS;

function aiSim(): Simulation {
  return new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(128, 96) });
}

function ctxOf(sim: Simulation, tick: number, fog?: FogState, seed = SEED): SystemContext {
  return {
    content: aiContent(),
    rng: new Rng(seed),
    names: new PersonalNames(1, []),
    tick,
    events: new EventBuffer(),
    commands: new CommandQueue(),
    ...(sim.terrain !== undefined ? { terrain: sim.terrain } : {}),
    ...(fog !== undefined ? { fog } : {}),
  };
}

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('setup: the fixture map builds no terrain graph');
  return sim.terrain;
}

function place(sim: Simulation, buildingType: number, at: { x: number; y: number }, owner: number): Entity {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.x,
    y: at.y,
    owner,
  });
  sim.step();
  for (const e of sim.world.query(Building, Owner)) {
    if (sim.world.get(e, Building).buildingType === buildingType && sim.world.get(e, Owner).player === owner)
      return e;
  }
  throw new Error(`setup: building ${buildingType} of ${owner} missing`);
}

function spawnAt(
  sim: Simulation,
  spots: readonly { x: number; y: number }[],
  jobType: number,
  owner: number,
): Entity[] {
  const before = new Set(sim.world.query(Settler));
  for (const { x, y } of spots)
    sim.enqueueSetup({ kind: 'spawnSettler', jobType, x, y, tribe: VIKING, owner });
  sim.step();
  return [...sim.world.query(Settler)].filter((e) => !before.has(e));
}

/** `count` men of `jobType` on a tight grid around `at`, inside the door's gather ring. */
function band(sim: Simulation, count: number, at: { x: number; y: number }, jobType: number, owner = SEAT) {
  const spots = Array.from({ length: count }, (_, i) => ({
    x: at.x - 4 + 2 * (i % 5),
    y: at.y + 2 * Math.floor(i / 5),
  }));
  return spawnAt(sim, spots, jobType, owner);
}

function holdPosture(
  sim: Simulation,
  plan: MilitaryPlan,
  posture: MilitaryPosture,
  seat: { difficulty?: ComputerDifficulty; archetype?: EconomicArchetype } = {},
): void {
  let carrier = aiControlEntity(sim.world, SEAT);
  if (carrier === null) {
    carrier = sim.world.create();
    sim.world.add(carrier, AiControl, {
      player: SEAT,
      computerEnabled: true,
      modules: computerModuleEnables(),
      mapAiEnabled: true,
      difficulty: seat.difficulty ?? 'hard',
    });
  }
  const inputs = {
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
  const military = { ...selectPosture(plan, inputs, null), posture, plan, decidedAt: 0, challenger: null };
  const economy = {
    archetype: seat.archetype ?? 'standard',
    sides: [],
    evidence: [],
    decidedAt: 0,
  };
  if (sim.world.has(carrier, ComputerStrategy)) sim.world.remove(carrier, ComputerStrategy);
  sim.world.add(carrier, ComputerStrategy, { economy, military });
}

/** The seat's raid cadence drawn and already due, so a case opens its raid on its first look. */
function raidDue(sim: Simulation): void {
  const carrier = aiControlEntity(sim.world, SEAT);
  if (carrier === null) throw new Error('setup: the seat has no computer carrier');
  const readyAt = {} as Record<OperationKind, number>;
  for (const kind of OPERATION_KINDS) readyAt[kind] = 0;
  readyAt.raid = 1;
  sim.world.add(carrier, ComputerOperations, { nextId: 1, operations: [], readyAt });
}

function teleport(sim: Simulation, e: Entity, at: HalfCellNode): void {
  const p = positionOfNode(at.hx, at.hy);
  const live = sim.world.mut(e, Position);
  live.x = p.x;
  live.y = p.y;
}

/** A harassing seat with its barracks and men at the door, an enemy headquarters, and the enemy's
 *  gatherers at `gatherers`; its raid due at once unless `drawn` is false. */
function raidWorld(
  gatherers: readonly { x: number; y: number }[],
  army = ARMY,
  jobType = BOWMAN,
  drawn = true,
) {
  const sim = aiSim();
  holdPosture(sim, 'harasser', 'harass');
  if (drawn) raidDue(sim);
  const barracks = place(sim, BARRACKS_TYPE, BARRACKS, SEAT);
  const terrain = terrainOf(sim);
  const door = terrain.coordsOf(interactionCell(sim.world, ctxOf(sim, 0), terrain, barracks));
  const men = band(sim, army, door, jobType);
  place(sim, HQ_TYPE, FOE_HQ, FOE);
  const prey = gatherers.flatMap((at) => spawnAt(sim, [at], COLLECTOR, FOE));
  return { sim, barracks, door, men, prey };
}

/** The first of the seat's decisions from `from` on which it looks for a raid. */
function lookFrom(from: number): number {
  let tick = Math.ceil(from / DECISION) * DECISION;
  while (!moduleBeatDue(tick, SEAT, RAID_LOOK_EVERY_DECISIONS)) tick += DECISION;
  return tick;
}

/** The seat's first decision that looks for a raid. */
const LOOK = lookFrom(0);

function decide(sim: Simulation, tick: number, fog?: FogState, seed = SEED) {
  return militaryModule.run(sim.world, ctxOf(sim, tick, fog, seed), SEAT);
}

function raids(sim: Simulation): OperationView[] {
  return seatOperationsOf(sim.world, SEAT).filter((op) => op.kind === 'raid');
}

function onlyRaid(sim: Simulation): OperationView {
  const [raid, ...more] = raids(sim);
  if (raid === undefined || more.length > 0) throw new Error(`expected one raid, got ${raids(sim).length}`);
  return raid;
}

describe('raid operations', () => {
  it('never shares a man with the wave the muster launches, nor with the home defence', () => {
    const { sim, barracks } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    decide(sim, LOOK);
    const raid = onlyRaid(sim);
    expect(raid.members).toHaveLength(RAID_BAND_MEN);
    const wave = sim.world.tryGet(barracks, WaveMarch);
    expect(wave, 'the rest marched as a wave').toBeDefined();
    const assault = seatOperationsOf(sim.world, SEAT).find((op) => op.kind === 'assault');
    expect(assault?.members).toEqual([...(wave?.men ?? [])]);
    for (const e of raid.members) {
      expect(wave?.men).not.toContain(e);
      expect(assault?.members).not.toContain(e);
    }
    const defence = planSettlementDefence(sim.world, ctxOf(sim, DECISION), terrainOf(sim), SEAT, true);
    for (const e of raid.members) expect(defence.available).not.toContain(e);
  });

  it('strikes an exposed gatherer over a nearer one under a tower', () => {
    const { sim, prey } = raidWorld([EXPOSED, GUARDED]);
    place(sim, TOWER_TYPE, FOE_TOWER, FOE);
    decide(sim, LOOK);
    expect(onlyRaid(sim).target.entity).toBe(prey[0]);
  });

  it('turns back once the enemy fighters it sees near it outweigh it', () => {
    const { sim, door } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    decide(sim, LOOK);
    decide(sim, LOOK + DECISION);
    expect(onlyRaid(sim).state).toBe('moving');
    band(sim, RAID_BAND_MEN, door, SPEARMAN, FOE);
    decide(sim, LOOK + 2 * DECISION);
    expect(onlyRaid(sim).state, 'an equal band does not turn it').toBe('moving');
    band(sim, 1, door, SPEARMAN, FOE);
    decide(sim, LOOK + 3 * DECISION);
    const raid = onlyRaid(sim);
    expect(raid.state).toBe('withdrawing');
    expect(raid.reason).toBe('outmatched');
  });

  it('sends its men at the gatherer as assaults once it stands on the target', () => {
    const { sim, prey } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    decide(sim, LOOK);
    decide(sim, LOOK + DECISION);
    const out = onlyRaid(sim);
    expect(out.state).toBe('moving');
    for (const e of out.members) teleport(sim, e, { hx: EXPOSED.x, hy: EXPOSED.y });
    const commands = decide(sim, LOOK + 2 * DECISION);
    expect(onlyRaid(sim).state).toBe('acting');
    for (const e of out.members)
      expect(commands).toContainEqual({ kind: 'attackUnit', entity: e, target: prey[0], assault: true });
  });

  it('walks out in a stance that seeks no fight and never attack-moves', () => {
    const { sim } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    const commands = [...decide(sim, LOOK)];
    const raiders = onlyRaid(sim).members;
    for (const e of raiders)
      expect(commands).toContainEqual({ kind: 'setStance', entity: e, mode: RAID_STANCE });
    for (let k = 1; k <= 3; k++) commands.push(...decide(sim, LOOK + k * DECISION));
    const walks = commands.filter(
      (c) => 'entity' in c && raiders.includes(c.entity) && c.kind !== 'setStance',
    );
    expect(walks.length).toBeGreaterThan(0);
    for (const c of walks) expect(c.kind).toBe('moveUnit');
  });

  it('turns back once an alarmed building has the band in its shooting reach', () => {
    const { sim, door } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    decide(sim, LOOK);
    decide(sim, LOOK + DECISION);
    const house = place(sim, HOME_TYPE, { x: door.x + 24, y: door.y }, FOE);
    decide(sim, LOOK + 2 * DECISION);
    expect(onlyRaid(sim).state, 'a house at peace turns no band').toBe('moving');
    sim.world.add(house, DefenceMode, {});
    decide(sim, LOOK + 3 * DECISION);
    expect(onlyRaid(sim).reason).toBe('defenceMode');
  });

  it('hands its men back in the attacking stance once home', () => {
    const { sim } = raidWorld([EXPOSED], ARMY, SPEARMAN);
    band(sim, 2 * ARMY, FOE_HQ, SPEARMAN, FOE);
    decide(sim, LOOK);
    const raiders = onlyRaid(sim).members;
    for (const e of raiders) sim.world.mut(e, Stance).mode = RAID_STANCE;
    holdPosture(sim, 'harasser', 'defend');
    decide(sim, LOOK + DECISION);
    expect(onlyRaid(sim).reason).toBe('postureChanged');
    const commands = decide(sim, LOOK + 2 * DECISION);
    expect(onlyRaid(sim).state).toBe('done');
    for (const e of raiders)
      expect(commands).toContainEqual({ kind: 'setStance', entity: e, mode: RAID_HOME_STANCE });
  });

  it('keeps a raid under way through a save', () => {
    const { sim } = raidWorld([EXPOSED]);
    decide(sim, LOOK);
    const bytes = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(bytes)), {
      content: aiContent(),
      map: grassNodeMap(128, 96),
    });
    expect(seatOperationsOf(restored.world, SEAT)).toEqual(seatOperationsOf(sim.world, SEAT));
    expect(serializeSaveGame(exportSaveGame(restored))).toBe(bytes);
  });

  it('never targets a gatherer it has not seen', () => {
    const { sim, prey } = raidWorld([EXPOSED]);
    const fog = sim.fog;
    if (fog === undefined) throw new Error('setup: a mapped sim has fog');
    fog.activeMode = FOG_MODE.CLASSIC_FOG_OF_WAR;
    const home = cellOfNode(BARRACKS.x, BARRACKS.y);
    fog.stampSight(SEAT, home.cx, home.cy, 6);
    decide(sim, LOOK, fog);
    expect(raids(sim)).toEqual([]);
    const seen = cellOfNode(EXPOSED.x, EXPOSED.y);
    fog.stampSight(SEAT, seen.cx, seen.cy, 2);
    decide(sim, lookFrom(LOOK + DECISION), fog);
    expect(onlyRaid(sim).target.entity).toBe(prey[0]);
  });

  describe('flank raids of a hard seat', () => {
    /** The raid world with the seat building up at home instead of harassing. */
    function buildingUp(seat: Parameters<typeof holdPosture>[3] = {}) {
      const world = raidWorld([EXPOSED]);
      const carrier = aiControlEntity(world.sim.world, SEAT);
      if (carrier !== null && seat.difficulty !== undefined)
        world.sim.world.mut(carrier, AiControl).difficulty = seat.difficulty;
      holdPosture(world.sim, 'balanced', 'prepare', seat);
      return world;
    }

    it('leaves the medium seat and the island start at home', () => {
      for (const seat of [{ difficulty: 'medium' as const }, { archetype: 'islands' as const }]) {
        const { sim } = buildingUp(seat);
        decide(sim, LOOK);
        expect(raids(sim), JSON.stringify(seat)).toEqual([]);
      }
    });
  });

  describe('the way to the target', () => {
    const HOME = { hx: 10, hy: 48 };
    const POCKET = { hx: 64, hy: 48 };
    const target = { ...POCKET, entity: null, owner: null };
    const tower = (hx: number, hy: number) => ({ at: { hx, hy }, postedPoints: 0 });
    const clearOf = (towers: readonly { at: HalfCellNode }[], at: HalfCellNode) =>
      towers.every((t) => nodeManhattan(t.at, at) > RAID_TOWER_CLEARANCE_NODES);

    it('goes straight in with nothing in the way, and round a tower that stands in it', () => {
      const sim = aiSim();
      const terrain = terrainOf(sim);
      const home = terrain.nodeAtClamped(HOME.hx, HOME.hy);
      expect(flankRoute(sim.world, terrain, home, target, [])).toEqual([]);
      const towers = [tower(37, 48)];
      const route = flankRoute(sim.world, terrain, home, target, towers);
      expect(route?.length).toBeGreaterThan(0);
      for (const at of route ?? []) expect(clearOf(towers, at), JSON.stringify(at)).toBe(true);
    });
  });
});
