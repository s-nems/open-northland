import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { type Command, components, FOG_MODE, FOG_STATE, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  AUTHORED_MAP_SIDE,
  authoredMapFile,
  decodedTerrain,
  meadowMap,
} from '../../../../content/test/support/world-maps.js';
import { buildMapWorld, startAssistantSwitches } from '../../../src/game/world/map-world.js';
import {
  AUTHORED_ENTITIES,
  AUTHORED_ROWS,
  scriptEntities,
  UNKNOWN_HOUSE,
} from '../../support/authored-entities.js';

/**
 * Which world the `?map=` entry lands on for a given decode, and the session rules it carries in.
 */

/** The entry's inputs with no URL flags set - each case supplies only what it exercises. */
const NO_SESSION_FLAGS = {
  seed: 7,
  content: {},
  machineSeats: [],
  assistantSeats: [],
  ...NO_RULE_OVERRIDES,
  missions: null,
} as const;

/** The authored join rows as a served IR document. Sound for these fixtures: the assembly reads the
 *  join lanes below plus the harvestable lanes, and this map places no objects. */
const AUTHORED_IR = AUTHORED_ROWS as ContentIr;

/** The sandbox catalog's headquarters and another house a starting paper names. */
const HEADQUARTERS = 1;
const OTHER_HOUSE = 41;
/** `[specialItems]` rows: a place-any and a headquarters paper for seat 0, a house paper for seat 1. */
const STARTING_PAPERS = [
  { player: 0, kind: 2, param: 0 },
  { player: 1, kind: 3, param: OTHER_HOUSE },
  { player: 0, kind: 3, param: HEADQUARTERS },
];

/** Custom rules a session sets: AI units at 250 percent hitpoints and a population limit. */
const AI_HITPOINTS_PCT = 250;
const POPULATION_LIMIT = 120;

describe('buildMapWorld', () => {
  it.each([null, FOG_MODE.OFF, FOG_MODE.RECON_FOG_OF_WAR])(
    'starts enabled scripts under classic fog unless overridden (%s)',
    (fog) => {
      const { sim } = buildMapWorld({
        ...NO_SESSION_FLAGS,
        map: authoredMapFile(),
        entities: scriptEntities(AUTHORED_ENTITIES),
        ir: AUTHORED_IR,
        script: { missions: { missions: [] }, participants: [0, 2] },
        missions: null,
        fog,
      });
      expect(sim.fogMode()).toBe(fog ?? FOG_MODE.CLASSIC);
      expect(sim.matchRules()).toEqual({ participants: [0, 2], victory: 'script', lastStanding: false });
    },
  );

  it('keeps disabled scripts from changing fog and the elimination match defaults', () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      script: { missions: { missions: [] }, participants: [0, 2] },
      missions: false,
      matchParticipants: [1, 3],
    });
    expect(sim.fogMode()).toBe(FOG_MODE.OFF);
    expect(sim.matchRules()).toEqual({ participants: [1, 3], victory: 'elimination', lastStanding: true });
  });

  it('lets an explicit empty participant fixture override the scripted roster', () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      script: { missions: { missions: [] }, participants: [0, 2] },
      missions: true,
      matchParticipants: [],
    });
    expect(sim.matchRules()).toEqual({ participants: [], victory: 'script', lastStanding: false });
  });

  it('plays a multiplayer goal table, with the script on or off', () => {
    for (const missions of [true, false]) {
      const { sim } = buildMapWorld({
        ...NO_SESSION_FLAGS,
        map: authoredMapFile(),
        entities: scriptEntities(AUTHORED_ENTITIES),
        ir: AUTHORED_IR,
        script: {
          missions: { missions: [] },
          participants: [0, 2],
          victory: 'goals',
          goals: [{ kind: 'lastStanding' }],
          scriptlessGoals: [{ kind: 'lastStanding' }],
        },
        missions,
        matchParticipants: [0, 2],
      });
      expect(sim.matchRules()).toEqual({ participants: [0, 2], victory: 'goals', lastStanding: true });
    }
  });

  it('plays the scriptless goal table with missions off, so a verdict row never strands the match', () => {
    for (const missions of [true, false]) {
      const { sim } = buildMapWorld({
        ...NO_SESSION_FLAGS,
        map: authoredMapFile(),
        entities: scriptEntities(AUTHORED_ENTITIES),
        ir: AUTHORED_IR,
        script: {
          missions: { missions: [] },
          participants: [0, 2],
          victory: 'goals',
          goals: [{ kind: 'wonByMission' }],
          scriptlessGoals: [{ kind: 'wonByMission' }, { kind: 'lastStanding' }],
        },
        missions,
        matchParticipants: [0, 2],
      });
      expect(sim.matchRules().lastStanding).toBe(!missions);
    }
  });

  it('falls back to the demo world when no map decoded, owned by the session seat', () => {
    const { Building, Owner, Settler } = components;
    const { sim, kind } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: null,
      ir: AUTHORED_IR,
      demoOwner: 3,
    });
    expect(kind).toBe('demo');
    // The HQ/joinery/gatherer/carrier cluster, every piece tagged to the seat so it stays selectable.
    const owners = [...sim.world.query(Building), ...sim.world.query(Settler)].map(
      (e) => sim.world.tryGet(e, Owner)?.player,
    );
    expect(owners).toEqual([3, 3, 3, 3]);
  });

  it('builds a bare world for a decoded map that authors no entities', () => {
    const world = buildMapWorld({ ...NO_SESSION_FLAGS, map: authoredMapFile(), ir: AUTHORED_IR });
    expect(world.kind).toBe('bare');
    expect([...world.sim.world.query(components.Position)]).toHaveLength(0);
    expect(world.harvestablePlacements).toEqual([]);
  });

  it("lays the map's painted roads where a walker stands, not on the map frame", () => {
    const meadow = { hx: AUTHORED_MAP_SIDE, hy: AUTHORED_MAP_SIDE };
    const nodes = Uint32Array.of(0, meadow.hy * 2 * AUTHORED_MAP_SIDE + meadow.hx);
    const map = lowerMapTerrain(
      decodedTerrain(AUTHORED_MAP_SIDE, AUTHORED_MAP_SIDE, { roads: { nodes } }),
      {},
    );
    const { sim } = buildMapWorld({ ...NO_SESSION_FLAGS, map, ir: AUTHORED_IR });
    expect(systems.roadNodeCount(sim.world)).toBe(1);
    expect(sim.terrain?.isRoad(sim.terrain.nodeAt(meadow.hx, meadow.hy))).toBe(true);
  });

  it("places a map's authored entities once the IR resolves them", () => {
    const { Building, Settler } = components;
    const { sim, kind } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
    });
    expect(kind).toBe('authored');
    expect([...sim.world.query(Building)]).toHaveLength(2);
    expect([...sim.world.query(Settler)]).toHaveLength(1);
  });

  it('falls back to a bare world when no authored entity resolves', () => {
    const unresolvable = {
      buildings: [{ ...UNKNOWN_HOUSE, player: 1, hx: 2, hy: 2 }],
      humans: [],
      animals: [],
    };
    const world = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(unresolvable),
      ir: AUTHORED_IR,
    });
    expect(world.kind).toBe('bare');
    expect([...world.sim.world.query(components.Position)]).toHaveLength(0);
  });

  it.each(['authored', 'bare'] as const)(
    'initializes fog before the %s map can pause for briefing',
    (kind) => {
      const { sim } = buildMapWorld({
        ...NO_SESSION_FLAGS,
        map: meadowMap(32, 32),
        ...(kind === 'authored' ? { entities: scriptEntities(AUTHORED_ENTITIES) } : {}),
        ir: AUTHORED_IR,
        fog: FOG_MODE.CLASSIC,
      });
      const fog = sim.fogView(0);
      expect(fog?.mode).toBe(FOG_MODE.CLASSIC);
      expect(fog?.stateAt(31, 31)).toBe(FOG_STATE.UNEXPLORED);
      if (kind === 'authored') expect(fog?.stateAt(4, 2)).toBe(FOG_STATE.VISIBLE);
    },
  );

  it('carries the session rules into the built world', () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      machineSeats: [2],
      assistantSeats: [0, 2],
      fog: FOG_MODE.RECON_FOG_OF_WAR,
      progression: false,
    });
    expect(sim.fogMode()).toBe(FOG_MODE.RECON_FOG_OF_WAR);
    expect(sim.professionProgressionEnabled()).toBe(false);
    expect(components.isMachinePlayer(sim.world, 2)).toBe(true);
    expect(components.isMachinePlayer(sim.world, 1)).toBe(false);
    expect(sim.assistantUpgradesTools(0)).toBe(true);
    expect(sim.assistantUpgradesTools(1)).toBe(false);
  });

  it('sets the custom rules before the map places its units, the machine seats under the AI rules', () => {
    const { Building, CustomRules, Settler } = components;
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      machineSeats: [2],
      aiHitpoints: AI_HITPOINTS_PCT,
      populationLimit: POPULATION_LIMIT,
    });
    // Setup commands apply in order within a tick, so a carrier minted before every placed unit was
    // there when each of them was placed.
    const carrier = sim.world.lowestEntityWith(CustomRules);
    const placed = [...sim.world.query(Building), ...sim.world.query(Settler)];
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.every((entity) => carrier !== null && carrier < entity)).toBe(true);
    expect(components.unitHitpointsPct(sim.world, 2)).toBe(AI_HITPOINTS_PCT);
    expect(components.unitHitpointsPct(sim.world, 0)).toBe(components.STANDARD_RULE_PCT);
    expect(components.populationLimit(sim.world)).toBe(POPULATION_LIMIT);
  });

  it("leaves the world's own rules alone when no flag is set", () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
    });
    expect(sim.fogMode()).toBe(FOG_MODE.OFF);
    expect(sim.professionProgressionEnabled()).toBe(true);
    expect(sim.assistantGrants(0)).toEqual([]);
    // A standard game sets no custom rule at all.
    expect(sim.world.lowestEntityWith(components.CustomRules)).toBeNull();
  });

  it("seeds the sim's diplomacy table from the script rows before the placement tick", () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      script: {
        diplomacy: [
          { from: 0, to: 1, state: 'friend' },
          { from: 1, to: 0, state: 'neutral' },
        ],
      },
    });
    expect(sim.diplomacyStance(0, 1)).toBe('friend');
    expect(sim.diplomacyStance(1, 0)).toBe('neutral');
    expect(sim.diplomacyStance(0, 2)).toBe('enemy'); // no roster: an unauthored pair keeps the hostile default
  });

  it('starts a roster pair the rows leave unset neutral, as the original loader does', () => {
    const seat = (player: number) => ({ player, type: 'ai' as const, tribeId: 1, colorId: player });
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      playerRoster: [seat(0), seat(1), seat(2)],
      // The session's table: an authored row, then a lobby row.
      diplomacy: [
        { from: 0, to: 1, state: 'enemy' },
        { from: 2, to: 0, state: 'friend' },
      ],
    });
    expect(sim.diplomacyStance(0, 1)).toBe('enemy');
    expect(sim.diplomacyStance(2, 0)).toBe('friend');
    expect(sim.diplomacyStance(1, 0)).toBe('neutral');
    expect(sim.diplomacyStance(1, 2)).toBe('neutral');
    expect(sim.diplomacyStance(0, 2)).toBe('neutral');
    // A seat the roster never declares is not filled.
    expect(sim.diplomacyStance(0, 3)).toBe('enemy');
  });

  it("locks the pairs a map's relation rows make unchangeable or hide, before the first tick", () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      script: {
        relationFlags: [
          { kind: 'notChangeable', a: 0, b: 1 },
          { kind: 'hide', a: 2, b: 0 },
          { kind: 'hideDetails', a: 0, b: 3 },
        ],
      },
    });
    expect(sim.diplomacyLocked(1, 0)).toBe(true);
    expect(sim.diplomacyLocked(0, 2)).toBe(true);
    expect(sim.diplomacyLocked(0, 3)).toBe(false); // a closed page is the window's rule, not a lock
  });

  it('keeps every pair hostile when the map ships neither a roster nor diplomacy rows', () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
    });
    expect(sim.diplomacyStance(0, 1)).toBe('enemy');
  });

  it("hands each player the script's starting papers, in authored order, before the placement tick", () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      specialItems: STARTING_PAPERS,
    });
    expect(sim.papers(0)).toEqual([
      { kind: 'placeAny', param: 0 },
      { kind: 'placeHouse', param: HEADQUARTERS },
    ]);
    expect(sim.papers(1)).toEqual([{ kind: 'placeHouse', param: OTHER_HOUSE }]);
    expect(sim.papers(2)).toEqual([]);
  });

  it('bans papers after handing out the starting ones, so a seat keeps only its headquarters paper', () => {
    const { sim } = buildMapWorld({
      ...NO_SESSION_FLAGS,
      map: authoredMapFile(),
      entities: scriptEntities(AUTHORED_ENTITIES),
      ir: AUTHORED_IR,
      specialItems: STARTING_PAPERS,
      papers: false,
    });
    expect(sim.papers(0)).toEqual([{ kind: 'placeHouse', param: HEADQUARTERS }]);
    expect(sim.papers(1)).toEqual([]);
  });
});

it('omits a closed authored seat’s entities, AI, match participation and script spawns', () => {
  const { sim } = buildMapWorld({
    ...NO_SESSION_FLAGS,
    map: authoredMapFile(),
    entities: scriptEntities(AUTHORED_ENTITIES),
    ir: AUTHORED_IR,
    playerRoster: [{ player: 0, type: 'none', tribeId: 1, colorId: 0 }],
    machineSeats: [0],
    assistantSeats: [0],
    matchParticipants: [0, 1],
  });
  expect(
    [...sim.world.query(components.Owner)].filter(
      (entity) => sim.world.get(entity, components.Owner).player === 0,
    ),
  ).toEqual([]);
  expect([...sim.world.query(components.Building)]).toHaveLength(1);
  expect(components.isMachinePlayer(sim.world, 0)).toBe(false);
  expect(sim.matchRules().participants).toEqual([1]);
  expect(components.isSeatUnplayed(sim.world, 0)).toBe(true);
  expect(components.isSeatUnplayed(sim.world, 1)).toBe(false);
});

describe('startAssistantSwitches', () => {
  it('switches only the tool upgrade on at world start, once per seat: every give switch and the flag follow start off', () => {
    const sent: Command[] = [];
    startAssistantSwitches({ enqueueSetup: (c) => sent.push(c) }, [0, 2, 0]);
    expect(sent).toEqual([
      { kind: 'setAssistantUpgradeTools', player: 0, enabled: true },
      { kind: 'setAssistantUpgradeTools', player: 2, enabled: true },
    ]);
  });
});
