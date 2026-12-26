import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  ASSISTANT_ARMING_INTENTS,
  AssistantWeaponVetoes,
  Building,
  Chest,
  CUSTOM_RULE_BOUNDS,
  CUSTOM_RULE_NUMBERS,
  FOG_MODE,
  FROST_FULL,
  Hero,
  JobAssignment,
  MAX_STORAGE_CAPACITY_FACTOR,
  Marriage,
  Monster,
  PAPER_KINDS,
  Palisade,
  type Paper,
  PathFollow,
  PathRequest,
  PRODUCTION_UNLIMITED,
  Residence,
  Resting,
  Settler,
  Sheltering,
  VEHICLE_STANCES,
  Vehicle,
  VehicleDrive,
} from '../../src/components/index.js';
import { COMMAND_ISSUER } from '../../src/core/commands/index.js';
import type { Entity } from '../../src/ecs/world.js';
import {
  CORE_INVARIANTS,
  type Command,
  checkInvariants,
  exportSaveGame,
  halfCellMapFromCells,
  type Invariant,
  type LoggedCommand,
  type PlayerCommand,
  parseCommandEnvelope,
  parseSaveGame,
  playerCommand,
  Rng,
  restoreSimulation,
  type ScriptLandscapeType,
  Simulation,
  serializeSaveGame,
  setupCommand,
  stepReplaying,
  systems,
  type TerrainMap,
} from '../../src/index.js';
import { type ChestSpec, createChest } from '../../src/systems/chests/index.js';
import { placing } from '../fixtures/buildings.js';
import { withLooks } from '../fixtures/content/looks.js';
import { testContent } from '../fixtures/content.js';

/**
 * Seeded command-stream fuzz covers input combinations that curated goldens miss. It checks
 * run-twice hashes, command replay, save round-trips, invariants, and cache coherence. Invalid
 * commands are included so stale targets and rejected orders remain deterministic; generation
 * depends only on its own RNG.
 */

const VIKING = 1;
/** A type id absent from every fixture table - the unknown-id skip path. */
const INVALID_TYPE = 99;
// The types {@link fuzzContent} appends take ids the fixture leaves free, which it asserts: the content
// index resolves a duplicated id to the fixture's entry, so a shadowed type would place as the fuzz's own
// and then run as the fixture's in every system.
/** A FOOTPRINTED building type, so the stream exercises the ground-collision gate and `force`'s
 *  collision-skip - random anchors on the small map often clip the reserved ring off the edge or overlap
 *  an earlier house. */
const FOOTPRINTED_TYPE = 11;
/** A HOME building type so `assignHouse` and the family loop reach their ACCEPT paths - without it every
 *  fuzzed house assignment dies on the `builtHomeType` gate and the wedding/birth machinery never runs. */
const HOME_TYPE = 12;
/** The fuzz home's upgrade target (`HOME_TYPE.upgradeTarget`), so `upgradeBuilding` rolls reach the
 *  ACCEPT path: the home re-opens as an upgrade site (stash + separate hold + difference bill) and can
 *  organically finish when the fuzzed stream happens to deliver its wood and hammer it. */
const HOME_TIER2_TYPE = 10;
/** The fuzz home's top tier, so a targeted roll can skip a tier in one site. */
const HOME_TIER3_TYPE = 98;
/** What an upgrade roll names: the next tier (omitted), a skip, its own tier, an unknown type. */
const UPGRADE_TARGETS = [undefined, HOME_TIER2_TYPE, HOME_TIER3_TYPE, HOME_TYPE, INVALID_TYPE] as const;
/** The garrison-capable type the harness alarms. */
const SHELTER_TYPE = 30;
/** The fixture's `food_simple` good - what the fuzz home's larder stocks and the preamble drops. */
const FOOD_GOOD = 3;
/** Building types: HQ / sawmill / temple / tech-gated smithy / footprinted hut / home / unknown. */
const BUILDING_TYPES = [1, 2, 3, 4, FOOTPRINTED_TYPE, HOME_TYPE, INVALID_TYPE] as const;
/** The papers the grant and placement rolls share: place-any, the home named, a stocked hut, and an
 *  inert indulgence - a placement's covers-the-house accept path and both refusals (another house
 *  named, a kind that places nothing). */
const FUZZ_PAPERS: readonly Paper[] = [
  { kind: 'placeAny', param: 0 },
  { kind: 'placeHouse', param: HOME_TYPE },
  { kind: 'placeStockedHouse', param: FOOTPRINTED_TYPE },
  { kind: 'indulgence', param: 0 },
];
/** Chest types: a food heap, a place-any paper, three civilians. */
const FOOD_CHEST = 20;
const ANY_HOUSE_CHEST = 50;
const CIVILISTS_CHEST = 92;
/** The chests {@link fuzzSim} stands before tick 1, taking ids `[1, PREAMBLE_CHESTS.length]`: two wooden
 *  ones any adult opens (goods heaped, a paper granted) and a magical one no fuzzed trade can, so the
 *  open-chest rolls reach the walk + clip + hand-out as well as the lock, gone-chest and stale skips. */
const PREAMBLE_CHESTS: readonly ChestSpec[] = [
  { kind: 'wooden', contents: FOOD_CHEST, x: 4, y: 4 },
  { kind: 'wooden', contents: ANY_HOUSE_CHEST, x: 20, y: 4 },
  { kind: 'magical', contents: CIVILISTS_CHEST, x: 4, y: 20 },
];
const CHEST_IDS = PREAMBLE_CHESTS.map((_, i) => (i + 1) as Entity);
/** The first preamble chest, the food one: its opening is the pinned coverage. */
const FOOD_CHEST_ID = 1 as Entity;

/** A footprinted RESOURCE good the stream drops at runtime via `placeResource` - reuses the fixture's
 *  wood good (typeId 1, whose felling lifecycle is already modelled), joined to a landscape logic type +
 *  a gfx record carrying a 1-cell walk/build/work footprint. With this, a `placeResource{good:1}` runs
 *  the CREATE path (footprint stamp + the incremental blocked-cell cache) under the fuzzed stream, not
 *  just the skip path; other goods stay footprint-less and skip. Fuzz-local (the golden fixtures stay
 *  untouched - a footprint on a shared good would re-gate their pinned resource placements). */
const RESOURCE_GOOD = 1;
const RESOURCE_LANDSCAPE_TYPE = 20;
const RESOURCE_GFX_INDEX = 200;

/** The fixture content plus the footprinted hut, the home, the soldier's sword class, and the footprinted
 *  wood resource - all fuzz-local so the golden fixtures stay untouched (a footprint on a shared type would
 *  re-gate the goldens' pinned placements). */
function fuzzContent() {
  const base = testContent();
  assertFreeIds('building', base.buildings, [FOOTPRINTED_TYPE, HOME_TYPE, HOME_TIER2_TYPE, SHELTER_TYPE]);
  assertFreeIds('job', base.jobs, [SWORD_CLASS, CATAPULT_JOB]);
  assertFreeIds('weapon', base.weapons, [FUZZ_SWORD_WEAPON, FUZZ_LONG_SWORD_WEAPON, FUZZ_CATAPULT_WEAPON]);
  assertFreeIds('landscape', base.landscape, [RESOURCE_LANDSCAPE_TYPE]);
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [
        ...base.jobs,
        { typeId: SWORD_CLASS, id: 'soldier_sword', plays: { profession: SOLDIER_JOB, armed: true } },
        { typeId: CATAPULT_JOB, id: 'vehicle_catapult' },
      ],
      // The catapult's stone (`weapons.ini` type 21's shape), so a crewed catapult in the stream fires and
      // its ground burst runs under the fuzzed orders; and the soldier's sword class armed with the
      // fixture's two swords, so a soldier holding either is played as it, a weapon he takes up or lays
      // down re-arms him, and a weapon veto or order roll lands on goods a class arms with.
      weapons: [
        ...base.weapons,
        {
          typeId: FUZZ_SWORD_WEAPON,
          id: 'fuzz_sword',
          tribeType: VIKING,
          jobType: SWORD_CLASS,
          mainType: SWORD_MAIN_TYPE,
          goodType: SWORD_GOOD,
          minRange: 1,
          maxRange: 1,
          damage: { '0': 50 },
        },
        {
          typeId: FUZZ_LONG_SWORD_WEAPON,
          id: 'fuzz_long_sword',
          tribeType: VIKING,
          jobType: SWORD_CLASS,
          mainType: SWORD_MAIN_TYPE,
          goodType: LONG_SWORD_GOOD,
          minRange: 1,
          maxRange: 1,
          damage: { '0': 70 },
        },
        {
          typeId: FUZZ_CATAPULT_WEAPON,
          id: 'fuzz_catapult',
          tribeType: VIKING,
          jobType: CATAPULT_JOB,
          mainType: 7,
          munitionType: 2,
          speed: 3,
          damageType: 2,
          minRange: 8,
          maxRange: 24,
          damage: { '0': 8000, '6': 350, '7': 3625 },
          impactSmokeTicks: 20,
        },
      ],
      buildings: [
        ...base.buildings,
        {
          typeId: HOME_TYPE,
          id: 'fuzz_home',
          kind: 'home',
          homeSize: 2,
          // A stocked larder is what arms the birth path.
          stock: [{ goodType: FOOD_GOOD, capacity: 5 }],
          // The harness alarms the nucleus home too, a second shelter for a seed whose stream razes the first.
          shelterCapacity: 2,
          upgradeTarget: HOME_TIER2_TYPE,
        },
        {
          typeId: HOME_TIER2_TYPE,
          id: 'fuzz_home_tier2',
          kind: 'home',
          homeSize: 3,
          stock: [{ goodType: FOOD_GOOD, capacity: 5 }],
          // The upgrade difference bill: 1 wood - deliverable by the fuzzed carriers/drops.
          construction: [{ goodType: RESOURCE_GOOD, amount: 1 }],
          upgradeTarget: HOME_TIER3_TYPE,
        },
        {
          typeId: HOME_TIER3_TYPE,
          id: 'fuzz_home_tier3',
          kind: 'home',
          homeSize: 4,
          stock: [{ goodType: FOOD_GOOD, capacity: 5 }],
          construction: [{ goodType: RESOURCE_GOOD, amount: 1 }],
        },
        {
          typeId: SHELTER_TYPE,
          id: 'fuzz_shelter',
          kind: 'workplace',
          // The one fuzzed type that takes a garrison, placed in the preamble and alarmed mid-run, so the
          // claim and release protocol interleaves with the fuzzed demolish, upgrade, job-change and kill
          // streams instead of every `setDefenceMode` roll dying on the no-garrison gate.
          shelterCapacity: 2,
        },
        {
          typeId: FOOTPRINTED_TYPE,
          id: 'footprinted_hut',
          kind: 'workplace',
          footprint: {
            blocked: [{ dx: 0, dy: 0 }],
            familyBody: [
              { dx: 0, dy: 0 },
              { dx: 1, dy: 0 },
            ],
            reserved: [-1, 0, 1].flatMap((dy) => [-1, 0, 1, 2].map((dx) => ({ dx, dy }))),
          },
        },
      ],
      landscape: [
        ...base.landscape,
        { typeId: RESOURCE_LANDSCAPE_TYPE, id: 'wood_node', walkable: true, buildable: true },
      ],
      landscapeGfx: [
        ...base.landscapeGfx,
        {
          index: RESOURCE_GFX_INDEX,
          editName: 'fuzz wood node',
          logicType: RESOURCE_LANDSCAPE_TYPE,
          maxValency: 3,
          isWorkable: true,
          // [state, x, y, run] - one blocked cell at the node's own tile (the full-state footprint).
          walkBlockAreas: [[1, 0, 0, 1]],
          buildBlockAreas: [[1, 0, 0, 1]],
          workAreas: [[1, 0, 0, 1]],
        },
      ],
      gatheringPipeline: [
        ...base.gatheringPipeline,
        {
          goodType: RESOURCE_GOOD,
          goodId: 'wood',
          harvestAtomic: 24,
          bioLandscape: true,
          harvest: { landscapeType: RESOURCE_LANDSCAPE_TYPE, gfxIndices: [RESOURCE_GFX_INDEX] },
        },
      ],
    }),
  );
}
function assertFreeIds(
  table: string,
  rows: readonly { readonly typeId: number }[],
  ids: readonly number[],
): void {
  for (const id of ids) {
    if (rows.some((row) => row.typeId === id))
      throw new Error(`fuzz ${table} id ${id} shadows a fixture row`);
  }
}

/** The fixture catapult's vehicle job, which the fuzz-local stone is bound to. */
const CATAPULT_JOB = 54;
/** Herd tribes: bear pack / bee / boar / cow / deer, the hitpoints-0 decorative butterfly (spawns
 *  nothing), plus two non-animals (viking, unknown) - skipped. */
/** A cart, a ship, a catapult and an id the fixture lacks. */
const VEHICLE_TYPES = [1, 3, 5, INVALID_TYPE] as const;
const HERD_TRIBES = [10, 11, 12, 13, 14, 15, VIKING, INVALID_TYPE] as const;
/** The leather armor of the combatant-spawn extras. */
const LEATHER = 1;
const COMBATANT_HITPOINTS = 500;
// The worn goods some spawn rolls stamp. All three resolve in `fuzzContent()`, so the effects that
// read the content class - boots speed + walking wear, the tool credit + per-cycle wear, an auto-drunk
// mead and the half-health healing sip - actually run under the stream instead of short-circuiting on an
// unknown good.
const SHOES_GOOD = 8;
const MEAD_GOOD = 13;
const HEAL_POTION_GOOD = 16;
const MAX_USE_PCT = 100;
/** The fixture's sword good, the weapon good the stream's veto rolls land on. */
const SWORD_GOOD = 9;
/** The fixture's long sword, the fuzz sword class's second good. */
const LONG_SWORD_GOOD = 17;
/** Weapon type ids no fixture row uses, for the sword and stone classes {@link fuzzContent} adds. */
const FUZZ_SWORD_WEAPON = 22;
const FUZZ_LONG_SWORD_WEAPON = 23;
const FUZZ_CATAPULT_WEAPON = 21;
/** The sword class of the weapon table's `mainType` column. */
const SWORD_MAIN_TYPE = 3;
/** The fixture's wooden tool - the good a fighter may not wear, worn by some spawn rolls so the
 *  enlist shed (join-the-hands, ground drop, part-used destroy) runs mid-stream. */
const TOOL_GOOD = 11;
/** An equip id no fixture good defines: the unknown-good skip path of the order validation. */
const UNKNOWN_EQUIP_GOOD = 30;
/** Equip-order slot groups: the five valid categories the `equipGood`/`unequipGood` rolls draw from. */
const EQUIP_GROUPS = ['boots', 'tool', 'weapon', 'armor', 'misc'] as const;
/** Equip-order goods: the fixture's equippables (shoes/sword/fur_boots/wooden tool), a non-equippable
 *  (wood), an id outside the fixture and a wild invalid one - the accept + every skip path of the
 *  `equipGood` validation, the tool including the fighter-refusal and the shed-on-enlist branches. */
const EQUIP_ORDER_GOODS = [
  SHOES_GOOD,
  SWORD_GOOD,
  10,
  TOOL_GOOD,
  RESOURCE_GOOD,
  UNKNOWN_EQUIP_GOOD,
  INVALID_TYPE,
] as const;
/** The fixture's one armor good, leather's. */
const LEATHER_GOOD = 1;
/** Weapon order lists: the fuzz sword class's two goods both ways round (one is not the default, so the
 *  carrier lives), the empty one, a repeat and an armor. */
const WEAPON_ORDERS = [
  [SWORD_GOOD, LONG_SWORD_GOOD],
  [LONG_SWORD_GOOD, SWORD_GOOD],
  [],
  [SWORD_GOOD, SWORD_GOOD],
  [LEATHER_GOOD],
] as const;
/** Armor order lists: the valid one, the empty one, a repeat and a weapon, each also tried as the
 *  switched-off list. */
const ARMOR_ORDERS = [[LEATHER_GOOD], [], [LEATHER_GOOD, LEATHER_GOOD], [SWORD_GOOD]] as const;
/** Owner slots: two valid players + one out-of-range (rejects the whole command) - exercises the
 *  command system's owner-field check. */
const OWNERS = [0, 1, 99] as const;
/** The two valid owners the preamble allies from its second tick, sharing one fog mask. */
const ALLY_PAIR = [OWNERS[0], OWNERS[1]] as const;
/** The tick the second ally turns hostile, splitting the shared mask. */
const ALLY_SPLIT_TICK = 120;
/** The seat the stream's player envelopes claim - the preamble's owner, so a share of them reach the
 *  gate's ACCEPT branch instead of only its refusals. */
const FUZZ_SEAT = 0;
/** The first tick the harness raises its scripted alarms on, and how often it puts them back up. Raising
 *  once is not enough: the stream's own alarm flips (case 43) and a seat handed to the strategic AI - which
 *  stands its town back up when it sees no enemy (`computer-player/military/defence/alarm.ts`) - both take a
 *  raised alarm off again, and a seed that lost it before any civilian claimed would quietly turn the whole
 *  defence half of the stream into a skip path. A raise on an already-alarmed building is a no-op, so the
 *  cadence perturbs nothing on its own. */
const ALARM_RAISED_FROM = 200;
const ALARM_RERAISE_EVERY = 20;
/** The harness walks everyone under cover out on this cadence, and the alarm draws them back in. */
const COVER_WALK_EVERY = 50;
const COVER_WALK_NODE = { x: 6, y: 20 };
/** Military-mode ids: the five valid `MILITARY_MODE`s + one out-of-range (skipped) - exercises `setStance`. */
const STANCE_MODES = [0, 1, 2, 3, 4, 7] as const;
/** Fog modes: the five valid `FOG_MODE`s + one out-of-range (skipped) - exercises `setFogMode`, the
 *  VisionSystem's rebuild/downgrade/reset paths, and the fog-mask bytes `hashState` mixes in. */
const FOG_MODES = [0, 1, 2, 3, 4, 9] as const;
/** Entity-targeting commands draw ids from [1, TARGET_ID_RANGE] - live, dead, and never-created. */
const TARGET_ID_RANGE = 80;
/** The AIMED family commands (rolls 24–26) draw ids from [1, NUCLEUS_ID_RANGE] instead - the band the
 *  {@link runFuzz} preamble's home + six adults land in (plus early stream spawns/buildings, so
 *  wrong-kind and same-sex skips stay in the mix). The wide-range variants (rolls 21–23) alone
 *  virtually never hit an eligible target in a 300-tick stream, leaving the wedding/household/birth
 *  machinery - RNG-consuming, mid-tick-spawning, the likeliest desync source - fuzz-untouched. */
const NUCLEUS_ID_RANGE = PREAMBLE_CHESTS.length + 8;
/** The harness resends the scripted chest walk on this cadence until the chest opens. */
const CHEST_REORDER_EVERY = 100;
/** The harness flips the seat's veto on the sword good on this cadence, so a veto stands through most
 *  of the run whatever the random rolls draw; the rolls still cover the refusals. */
const WEAPON_VETO_EVERY = 150;
/** Group orders carry up to one fewer than this many members, an empty group included. */
const GROUP_SIZE_RANGE = 6;
/** ~1 command every this-many ticks keeps the stream busy without swamping the map. */
const COMMAND_EVERY = 4;
/** Hash checkpoint cadence - a run-twice divergence is localized to a 50-tick window. The save
 *  self-check round-trips at the same points, so its cost stays a dozen exports per run. */
const CHECKPOINT_EVERY = 50;

// A 16×12-CELL map, 12 columns of grass and a sea strip east of them - the graph is its 32×24 half-cell
// lattice, and command coords draw from the full NODE range so the fuzz exercises off-centre anchors
// (buildings/spawns on any half-cell) and vehicle orders onto the sea.
const LAND_W = 12;
const SEA_W = 4;
const MAP_W = LAND_W + SEA_W;
const MAP_H = 12;
/** The fixture ground types: walkable grass and water no walk crosses. */
const GRASS = 0;
const WATER = 1;
const NODE_W = MAP_W * 2;
const NODE_H = MAP_H * 2;
/** The anchors {@link runFuzz}'s preamble builds its home and its workshop on - the nodes an authored
 *  attachment can bind to before the stream places anything. */
const PREAMBLE_HOME_NODE = { x: 10, y: 10 } as const;
const PREAMBLE_WORK_NODE = { x: 6, y: 10 } as const;
/** The fixture sawmill the preamble stands on {@link PREAMBLE_WORK_NODE}, and the trade of its one worker
 *  slot, which the attached settler spawns in: an attachment is only ever posted in its own trade. */
const PREAMBLE_WORKSHOP_TYPE = 2;
const ATTACH_TRADE = 2;
/** The preamble's home, the first couple it spawns and the last man - ids mint after the chests, in
 *  setup order, each woman followed by her man. */
const NUCLEUS_HOME = (PREAMBLE_CHESTS.length + 1) as Entity;
const NUCLEUS_WIFE = (NUCLEUS_HOME + 1) as Entity;
const NUCLEUS_HUSBAND = (NUCLEUS_HOME + 2) as Entity;
const CHEST_OPENER = (NUCLEUS_HOME + 6) as Entity;
/** The preamble's attached settler, spawned after the three couples and the workshop. The attach assertion
 *  pins the id, so a preamble that grows another entity before it fails loudly here rather than quietly
 *  stopping the coverage. */
const ATTACHED_SETTLER = (CHEST_OPENER + 2) as Entity;
const FUZZ_SEEDS = [13, 29, 47] as const;

/** Wall rows on the fuzz map: a one-post wall and a horizontal gate in both states. The good is the
 *  fixture's wood, so a stream carrier can fill a site. */
const WALL_GFX = 691;
const CLOSED_GATE_GFX = 696;
const OPEN_GATE_GFX = 700;
const PALISADE_ROWS = [WALL_GFX, CLOSED_GATE_GFX, OPEN_GATE_GFX, INVALID_TYPE] as const;
const GATE_SPAN = [-2, -1, 0, 1, 2].map((dx) => ({ dx, dy: 0 }));
function wallRow(
  typeId: number,
  walk: readonly { dx: number; dy: number }[],
  gate?: { open: boolean; counterpartGfxIndex: number },
): ScriptLandscapeType {
  return {
    typeId,
    walk,
    build: walk,
    groups: [],
    wall: {
      maxHitpoints: 100,
      repairPerStrike: 3,
      construction: [{ goodType: RESOURCE_GOOD, amount: 1 }],
      ...(gate === undefined ? {} : { gate }),
    },
  };
}
const FUZZ_WALL_ROWS: readonly ScriptLandscapeType[] = [
  wallRow(WALL_GFX, [{ dx: 0, dy: 0 }]),
  wallRow(CLOSED_GATE_GFX, GATE_SPAN, { open: false, counterpartGfxIndex: OPEN_GATE_GFX }),
  wallRow(OPEN_GATE_GFX, [GATE_SPAN[0] ?? { dx: -2, dy: 0 }, GATE_SPAN[4] ?? { dx: 2, dy: 0 }], {
    open: true,
    counterpartGfxIndex: CLOSED_GATE_GFX,
  }),
];
/** The preamble's run of five owned walls, the one straight run a gate conversion can take. */
const PREAMBLE_WALL_ROW = 2;
const PREAMBLE_WALL_XS = [8, 9, 10, 11, 12] as const;
/** The ids the preamble walls take, after every other preamble entity; pinned by an assertion in
 *  {@link runFuzz}, so the aimed wall rolls keep hitting them. */
const PREAMBLE_WALL_IDS = PREAMBLE_WALL_XS.map((_, i) => (ATTACHED_SETTLER + 4 + i) as Entity);

/** The preamble's catapult and its soldier, minted after the walls; the harness crews it and orders a
 *  shot at open ground inside its band, so the burst runs on every seed under the stream's orders. */
const PREAMBLE_CATAPULT = (ATTACHED_SETTLER + 4 + PREAMBLE_WALL_XS.length) as Entity;
const PREAMBLE_GUNNER = (PREAMBLE_CATAPULT + 1) as Entity;
const PREAMBLE_CATAPULT_NODE = { x: 4, y: 20 } as const;
const PREAMBLE_GUNNER_NODE = { x: 4, y: 17 } as const;
/** Twelve nodes north of the catapult: inside the stone's 8..24 band. */
const PREAMBLE_SHOT_NODE = { hx: 4, hy: 8 } as const;
/** Open ground for the preamble's footprinted hut, its reserved ring clear of every other preamble body. */
const PREAMBLE_HUT_NODE = { x: 19, y: 12 } as const;
const CATAPULT_TYPE = 5;
const SOLDIER_JOB = 31;

/** The fixture's job of a woman, which its civilian folds her into: as a trade it is refused. */
const WOMAN_JOB = 105;
/** The fixture's civilian, the profession a woman and a child hold. */
const CIVILIST = 6;
/** The soldier's sword class {@link fuzzContent} adds, the fixture's hero profession and Hatschi, and its
 *  monster tribe with its one species. */
const SWORD_CLASS = 34;
const HERO_PROFESSION = 42;
const HATSCHI = 4;
const MONSTER_TRIBE = 16;
const MONSTER_SPECIES = 1;
/** Job types: idle / woodcutter / carpenter / hunter / scout / soldier (a catapult's crew) / carrier / woman /
 *  unknown. */
const JOB_TYPES = [0, 1, 2, 15, 27, SOLDIER_JOB, 36, WOMAN_JOB, INVALID_TYPE] as const;
/** Who a spawn roll makes: a man of each of {@link JOB_TYPES} but the woman's, or a person named whole. */
const SPAWN_PEOPLE = {
  woman: { jobType: CIVILIST, female: true },
  girl: { jobType: CIVILIST, stage: 'child', female: true },
  babyBoy: { jobType: CIVILIST, stage: 'baby' },
  hero: { jobType: HERO_PROFESSION, hero: HATSCHI },
  monster: { species: MONSTER_SPECIES, tribe: MONSTER_TRIBE },
} as const;
/** The preamble's people of every shape: a swordsman, a man of his seat's people and {@link SPAWN_PEOPLE}. */
const PREAMBLE_PEOPLE = [
  { jobType: SOLDIER_JOB, equipment: { weapon: { goodType: SWORD_GOOD } } },
  { jobType: CIVILIST, membership: 'seat' },
  ...Object.values(SPAWN_PEOPLE),
] as const;
const SPAWN_PICKS = [
  ...JOB_TYPES.filter((job) => job !== WOMAN_JOB),
  ...(Object.keys(SPAWN_PEOPLE) as (keyof typeof SPAWN_PEOPLE)[]),
] as const;

/** The preamble's trader, its handcart and the small ship it pins, on a route between two houses, all
 *  minted after the hut; the aimed vehicle and pin rolls below keep the pin's lock under the stream. */
const PREAMBLE_HUT = (PREAMBLE_GUNNER + 1) as Entity;
const PREAMBLE_TRADE_HOUSES = [(PREAMBLE_HUT + 1) as Entity, (PREAMBLE_HUT + 2) as Entity] as const;
const PREAMBLE_SHIP = (PREAMBLE_HUT + 3) as Entity;
const PREAMBLE_CART = (PREAMBLE_HUT + 4) as Entity;
const PREAMBLE_TRADER = (PREAMBLE_HUT + 5) as Entity;
/** The preamble's people of every shape, minted after the trader in {@link PREAMBLE_PEOPLE}'s order: the
 *  swordsman first, whom the harness disarms on {@link DISARM_TICK}. */
const PREAMBLE_SWORDSMAN = (PREAMBLE_TRADER + 1) as Entity;
const DISARM_TICK = 40;
const PREAMBLE_TRADE_HOUSE_NODES = [
  { x: 22, y: 8 },
  { x: 20, y: 20 },
] as const;
/** Three nodes out on the sea strip, moored off the east shore. */
const PREAMBLE_SHIP_NODE = { x: 2 * LAND_W + 3, y: 12 } as const;
const PREAMBLE_CART_NODE = { x: 22, y: 16 } as const;
const PREAMBLE_TRADER_NODE = { x: 22, y: 14 } as const;
/** The harness sails the pinned ship along the strip, calling its trader aboard, then unpins and pins it
 *  again, so every seed runs the lock's take-over and release under the stream. */
const PREAMBLE_SAIL_NODE = { x: 2 * LAND_W + 5, y: 4 } as const;
const SAIL_TICK = 20;
const UNPIN_TICK = 400;
const REPIN_TICK = 450;
const HEADQUARTERS_TYPE = 1;
const HANDCART_TYPE = 1;
const SHIP_TYPE = 3;
const TRADER_JOB = 25;

/** The middle wall of the preamble run, where the harness cuts its gate. */
const PREAMBLE_GATE_CENTRE = (ATTACHED_SETTLER + 6) as Entity;

/** The fuzz map: grass with the sea strip east of it, and the wall rows in its landscape catalog. */
function fuzzMap(): TerrainMap {
  const typeIds = new Array<number>(MAP_W * MAP_H).fill(GRASS);
  for (let row = 0; row < MAP_H; row++) typeIds.fill(WATER, row * MAP_W + LAND_W, (row + 1) * MAP_W);
  const map = halfCellMapFromCells({ width: MAP_W, height: MAP_H, typeIds });
  return { ...map, landscapes: { types: FUZZ_WALL_ROWS, placements: [] } };
}

/** A vehicle-order target: half the time the preamble's pinned ship or its trader's cart, else any id. */
function vehicleTarget(rng: Rng): Entity {
  return rng.int(2) === 0
    ? pick(rng, [PREAMBLE_SHIP, PREAMBLE_CART])
    : ((rng.int(TARGET_ID_RANGE) + 1) as Entity);
}

/** A rider-order target: half the time the preamble's trader, else any id. */
function riderTarget(rng: Rng): Entity {
  return rng.int(2) === 0 ? PREAMBLE_TRADER : ((rng.int(TARGET_ID_RANGE) + 1) as Entity);
}

/** A wall-order target: half the time one of the preamble walls, else any id. */
function wallTarget(rng: Rng): Entity {
  return rng.int(2) === 0 ? pick(rng, PREAMBLE_WALL_IDS) : ((rng.int(TARGET_ID_RANGE) + 1) as Entity);
}
/** Past the tribute table's 44 slots, so the out-of-range refusal is rolled too. */
const TRIBUTE_SLOT_RANGE = 48;
const TICKS = 600;

function pick<T>(rng: Rng, options: readonly T[]): T {
  const v = options[rng.int(options.length)];
  if (v === undefined) throw new Error('pick from empty options');
  return v;
}

/** One random command - a pure function of `rng` alone (NEVER world state; see the module doc). */
/** A Shift-click flag on every other queueable order. */
function queuedOr(rng: Rng): { queued?: true } {
  return rng.int(2) === 0 ? { queued: true } : {};
}

function nextCommand(rng: Rng, content: ContentSet): Command {
  const x = rng.int(NODE_W);
  const y = rng.int(NODE_H);
  // Every roll is an explicit case, so a modulus that drifts past the case list throws below instead
  // of silently dropping a command kind from the stream.
  const roll = rng.int(89);
  switch (roll) {
    case 31:
      // An AI-seat flip: valid players (the AiControl carrier created/updated/destroyed - the
      // computerPlayerSystem then runs its cadence over the seat) + an out-of-range one (skipped, still
      // logged). Sometimes with a partial module override - the full-record fill must hash and
      // replay identically.
      return {
        kind: 'setAiControl',
        player: pick(rng, OWNERS),
        enabled: rng.int(2) === 0,
        ...(rng.int(3) === 0
          ? { modules: { military: rng.int(2) === 0, houseBuild: rng.int(2) === 0 } }
          : {}),
      };
    case 24:
      // A marry order at a random id: live adults, children, already-married, unowned/dead targets.
      return { kind: 'marry', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 25:
      // A house assignment at random ids: real homes, wrong-kind buildings, settlers-as-house, dead ids.
      return {
        kind: 'assignHouse',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        house: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
      };
    case 26:
      // A make-child order at a random id: women/men/children/unmarried - mostly no-ops, all replayable.
      return {
        kind: 'makeChild',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        child: pick(rng, ['female', 'male'] as const),
      };
    case 33:
      // A house un-assignment at a random id: real housed families, unhoused adults, children,
      // unowned/dead targets - mostly no-ops, all replayable.
      return { kind: 'unassignHouse', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 34:
      // An AIMED house un-assignment - likely to hit a nucleus adult the stream's assignHouse rolls housed.
      return { kind: 'unassignHouse', entity: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity };
    case 27:
      // An AIMED marry (see NUCLEUS_ID_RANGE) - likely to hit a live adult and actually start a wedding.
      return { kind: 'marry', entity: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity };
    case 28:
      // An AIMED house assignment - likely to bind a nucleus adult to the preamble's built home.
      return {
        kind: 'assignHouse',
        entity: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity,
        house: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity,
      };
    case 29:
      // An AIMED make-child order - accepted once a nucleus wife is married (the stream's weddings).
      return {
        kind: 'makeChild',
        entity: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity,
        child: pick(rng, ['female', 'male'] as const),
      };
    case 0:
      return {
        kind: 'placeBuilding',
        ...placing(content, pick(rng, BUILDING_TYPES), VIKING),
        x,
        y,
        ...(rng.int(3) === 0 ? { underConstruction: true } : {}),
        ...(rng.int(2) === 0 ? { owner: pick(rng, OWNERS) } : {}),
        // Occasionally an authored-import-style forced placement (skips the tech/collision gates).
        ...(rng.int(4) === 0 ? { force: true } : {}),
        // Occasionally the admin tools' placement past the tech gate alone.
        ...(rng.int(4) === 0 ? { ignoreTechnology: true } : {}),
        // Occasionally an authored pre-stocked placement (every stock slot seeded to capacity).
        ...(rng.int(4) === 0 ? { fillStock: true } : {}),
        // Occasionally an authored starting stock (a decoded map's `addgoods` import).
        ...(rng.int(4) === 0 ? { initialGoods: [{ good: MEAD_GOOD, amount: rng.int(20) + 1 }] } : {}),
        // Occasionally a paper placement: spent when the owner holds that paper (the case-47 grants and
        // the paper chest), refused on a missing owner, an unheld paper or a kind that places nothing.
        ...(rng.int(3) === 0 ? { paper: pick(rng, FUZZ_PAPERS) } : {}),
      };
    case 1: {
      // Every third settler is a combatant (Health + armor + a walk pace) so the fuzz reaches the
      // combat/movement stamps, not just the economy.
      const combatant = rng.int(3) === 0;
      const who = pick(rng, SPAWN_PICKS);
      // A combatant soldier fights with a sword, played as its class from his first tick.
      const armed = combatant && who === SOLDIER_JOB;
      const sword = armed ? { weapon: { goodType: SWORD_GOOD } } : {};
      return {
        kind: 'spawnSettler',
        ...(typeof who === 'number'
          ? { jobType: who, tribe: VIKING }
          : { tribe: VIKING, ...SPAWN_PEOPLE[who] }),
        x,
        y,
        // A person of his seat's people on an even column, pinned to his own on an odd one, so both
        // shapes come without a draw of their own; a hero and a monster are pinned whatever it says.
        ...(x % 2 === 0 ? { membership: 'seat' as const } : {}),
        ...(combatant ? { hitpoints: COMBATANT_HITPOINTS, armorClass: LEATHER, moveSpeed: 4 } : {}),
        // Occasionally the settler also wears equipment (an `Equipment` stamp) - the used-up percent
        // varies with the rng so the pct→Fixed conversion is fuzzed for run-twice + replay equality.
        ...(rng.int(3) === 0
          ? {
              equipment: {
                ...sword,
                boots: { goodType: SHOES_GOOD, degreeOfUsePct: rng.int(MAX_USE_PCT + 1) },
                tool: { goodType: TOOL_GOOD, degreeOfUsePct: rng.int(MAX_USE_PCT + 1) },
                misc: [
                  { goodType: MEAD_GOOD, degreeOfUsePct: rng.int(MAX_USE_PCT + 1) },
                  { goodType: HEAL_POTION_GOOD, degreeOfUsePct: rng.int(MAX_USE_PCT + 1) },
                ],
              },
            }
          : armed
            ? { equipment: sword }
            : {}),
        ...(rng.int(2) === 0 ? { owner: pick(rng, OWNERS) } : {}),
        // Occasionally spawn a veteran (starting XP pairs) - the experience stamp must hash and
        // replay identically.
        ...(rng.int(4) === 0 ? { experience: [[rng.int(8), 1 + rng.int(200)]] as const } : {}),
        // Occasionally an authored gatherer resource pick (a decoded map's `setproducedgood`): the
        // harvestable wood good - a stamp only the gatherer trades in JOB_TYPES take - or an unknown
        // good the handler must reject. Both branches must hash and replay identically.
        ...(rng.int(4) === 0 ? { gatherGood: rng.int(2) === 0 ? RESOURCE_GOOD : INVALID_TYPE } : {}),
        // Occasionally an authored house attachment (a decoded map's `attachtohouse`), aimed at the
        // preamble's buildings or at a free node. Both shapes must hash and replay identically; the
        // preamble's own attached spawn is what covers the ACCEPT path.
        ...(rng.int(4) === 0
          ? { home: rng.int(2) === 0 ? PREAMBLE_HOME_NODE : { x: rng.int(NODE_W), y: rng.int(NODE_H) } }
          : {}),
        ...(rng.int(4) === 0
          ? {
              workplace: rng.int(2) === 0 ? PREAMBLE_WORK_NODE : { x: rng.int(NODE_W), y: rng.int(NODE_H) },
            }
          : {}),
      };
    }
    case 2:
      // Occasionally the count override (a map's one-record spawn), including the 0/negative shapes
      // the clamp must floor to one creature - both must hash and replay identically.
      return {
        kind: 'spawnAnimalHerd',
        tribe: pick(rng, HERD_TRIBES),
        x,
        y,
        ...(rng.int(3) === 0 ? { count: pick(rng, [0, 1, 2, -5] as const) } : {}),
        ...(rng.int(4) === 0 ? { holdsPlace: true } : {}),
      };
    case 3:
      // A cart, a ship or an unknown type: the accept path stands a vehicle whose hold, crew slots and
      // pool must hash, save and replay identically; the invalid one is the skipped-but-logged path.
      return {
        kind: 'createVehicle',
        vehicleType: pick(rng, VEHICLE_TYPES),
        x,
        y,
        tribe: VIKING,
        ...(rng.int(2) === 0 ? { owner: pick(rng, OWNERS) } : {}),
        ...(rng.int(3) === 0 ? { missionId: rng.int(4) } : {}),
      };
    case 4:
      // Random target ids hit live buildings, live NON-buildings (settlers, herds - must be
      // skipped), dead entities, and ids never created. All four must resolve deterministically.
      return { kind: 'demolish', building: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 5:
      // A move order at a random id: hits owned settlers (obeyed), unowned settlers / buildings /
      // dead ids (skipped). Exercises the moveUnit skip paths + the PlayerOrder timed override.
      // Every other one is Shift-queued behind the unit's current order.
      return { kind: 'moveUnit', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity, x, y, ...queuedOr(rng) };
    case 6:
      // An attack order at two random ids: hits owned combatants (obeyed → AttackOrder + chase),
      // non-combatant / unowned / dead issuers (skipped) and live/dead/non-combatant targets. Exercises
      // the attackUnit skip paths + the combat engagement drive under a fuzzed stream. Every other one is
      // an assault, whose flag must save and replay with the order.
      return {
        kind: 'attackUnit',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        target: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        ...(rng.int(2) === 0 ? { assault: true } : {}),
      };
    case 7:
      // A stance change at a random id: valid + out-of-range modes, owned/unowned/dead targets.
      // Exercises the setStance skip paths + the stance-gated engagement drive under a fuzzed stream.
      return {
        kind: 'setStance',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        mode: pick(rng, STANCE_MODES),
      };
    case 8: {
      // A resource node dropped at a random tile: good 1 (wood - FOOTPRINTED, so the create path runs:
      // footprint stamp + the incremental blocked-cell cache, including overlap counts when nodes stack)
      // and good 4 / unknown (no footprint → the skip path, still logged). One lifecycle marker per node
      // (tree / deposit / pluck-whole) - mutually exclusive, per the command contract.
      const life = rng.int(3);
      return {
        kind: 'placeResource',
        good: pick(rng, [RESOURCE_GOOD, 4, INVALID_TYPE]),
        x,
        y,
        remaining: rng.int(6) + 1,
        harvestAtomic: 24,
        ...(life === 0 ? { felling: true } : {}),
        ...(life === 1 ? { deposit: { levels: rng.int(4) + 1 } } : {}),
      };
    }
    case 9:
      // A worker assignment at two random ids: owned settlers bound to live buildings (obeyed when the
      // building has an open slot), plus non-settler/unowned/dead issuers and non-building/full/dead
      // targets. Exercises the assignWorker skip paths + the JobAssignment binding under a fuzzed stream.
      return {
        kind: 'assignWorker',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        building: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        // A fuzzed preference list (0..2 job ids, valid + unknown) - exercises the priority walk, the
        // building-doesn't-offer skip, and the empty-list no-op path.
        jobPriority: Array.from({ length: rng.int(3) }, () => pick(rng, JOB_TYPES)),
      };
    case 10:
      // A loose good pile dropped at a random tile: good 1 (wood - in the catalog, so the CREATE path runs:
      // a bare Stockpile+Position loose pile, NO GroundDrop, that rests in place) and an unknown good / a
      // zero amount (the skip path, still logged). Exercises `dropGood` under the fuzzed stream.
      return {
        kind: 'dropGood',
        good: pick(rng, [RESOURCE_GOOD, INVALID_TYPE]),
        x,
        y,
        amount: rng.int(4), // 0..3 - 0 hits the non-positive-amount skip
      };
    case 11:
      // A work-flag order at a random id + tile: hits owned gatherers (a flag is created, then relocated on
      // a repeat), non-gatherer / unowned / dead ids (skipped). Exercises setWorkFlag's create/move/skip
      // paths - including a WorkFlag/DeliveryFlag entity conjured mid-stream, whose delivery then spreads a
      // yard heap the drop/reap machinery must handle.
      return { kind: 'setWorkFlag', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity, x, y };
    case 12:
      // The global needs toggle: flips the WorldRules singleton mid-stream (creating it on first use),
      // freezing/unfreezing needs + starvation - the world-scope rule must hash and replay like any state.
      return { kind: 'setNeedsEnabled', enabled: rng.int(2) === 0 };
    case 13:
      // Debug kill at a random id: hits live settlers/animals (Health drained → reaped next tick), plus
      // non-settlers (buildings, incl. under-construction ones that carry Health) / dead / never-created
      // ids (gated out by the Settler check → skipped). All resolve deterministically.
      return { kind: 'debugKill', target: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 14:
      // Debug needs at a random id: owned/unowned settlers (fields set) + non-settler/dead ids (skipped).
      // Each need is present only sometimes, at a fuzzed percent → the pct→Fixed conversion is fuzzed for
      // run-twice + replay equality, the same way the equipment degree-of-use is above.
      return {
        kind: 'debugSetNeeds',
        target: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        ...(rng.int(2) === 0 ? { hunger: rng.int(101) } : {}),
        ...(rng.int(2) === 0 ? { fatigue: rng.int(101) } : {}),
        ...(rng.int(2) === 0 ? { piety: rng.int(101) } : {}),
        ...(rng.int(2) === 0 ? { enjoyment: rng.int(101) } : {}),
      };
    case 15:
      // Debug fill-stockpile at a random id: hits live buildings (every stock slot maxed) + non-building /
      // dead ids (skipped). Exercises the type-slot fill + the wrong-kind no-op under the fuzzed stream.
      return { kind: 'debugFillStockpile', target: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 16:
      // Debug complete-construction at a random id: hits construction sites (forced to built + event) +
      // built/non-building/dead ids (skipped - no UnderConstruction marker). Exercises the force-finish.
      return { kind: 'debugCompleteConstruction', target: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 17:
      // The fog mode: flips the FogRules singleton mid-stream across every mode (plus an invalid one -
      // the skip path). Exercises the VisionSystem's fog-of-war rebuild/downgrade, sticky sight
      // without it, the known-terrain view, the OFF reset, the combat/flee fog gates, and the mask
      // bytes in hashState.
      return { kind: 'setFogMode', mode: pick(rng, FOG_MODES) };
    case 18:
      // A builder assignment at two random ids: owned builders pinned to live construction sites
      // (obeyed → a pinned SiteAssignment), plus non-settler/unowned/dead issuers, non-builder trades,
      // and built/non-building/dead targets. Exercises the assignBuilder skip paths + the pinned-site
      // preference in planBuilder under a fuzzed stream.
      return {
        kind: 'assignBuilder',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        site: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
      };
    case 19:
      // A gatherer-filter order at a random id: valid wood, invalid/unsupported goods, and null (all),
      // against live gatherers plus wrong-kind/unowned/dead targets. The command must hash and replay even
      // when validation turns it into a no-op.
      return {
        kind: 'setGatherGood',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        goodType: pick(rng, [null, RESOURCE_GOOD, 4, INVALID_TYPE]),
      };
    case 20:
      // A production-goods order at a random id: empty (all-goods reset), single and multi-good picks,
      // duplicates, and invalid goods - against bound craft workers and gatherers plus unemployed/wrong-kind/
      // dead targets. The command must hash and replay even when validation turns it into a no-op.
      return {
        kind: 'setProductionGoods',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        goods: Array.from({ length: rng.int(3) }, () => pick(rng, [RESOURCE_GOOD, 4, 2, INVALID_TYPE])),
      };
    case 21:
      // A signpost order at a random id + tile: hits owned scouts (walk + hammer + a Signpost entity
      // conjured mid-stream, feeding the network memo, the placement blockers, and the vision stamp),
      // plus non-scout / unowned / dead issuers and illegal spots (skipped). Exercises the placeSignpost
      // create/skip paths, the spacing gate, and the erect order's abandon paths.
      return {
        kind: 'placeSignpost',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        x,
        y,
        ...queuedOr(rng),
      };
    case 22:
      // The signpost-navigation toggle: flips the SignpostRules singleton mid-stream, confining/freeing
      // every civilian's target scans + move orders - the rule must hash and replay like any state.
      return { kind: 'setSignpostNavigation', enabled: rng.int(2) === 0 };
    case 23:
      // A signpost tear-down at a random id: live signposts (destroyed - the network memo, blockers, and
      // vision must all re-derive) and non-signpost / dead targets (skipped).
      return { kind: 'demolishSignpost', signpost: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 35:
      // The profession-progression toggle: flips the ProgressionRules singleton mid-stream, lifting and
      // restoring the needfor*/jobEnables gates on staffing, harvest picks, and AI collector re-posts -
      // the rule must hash and replay like any state (the setSignpostNavigation pattern).
      return { kind: 'setProfessionProgression', enabled: rng.int(2) === 0 };
    case 30:
      // An upgrade order at a random id: built chained homes (re-opened as an upgrade site - stash,
      // separate hold, difference bill, or a skip's merged bill), plus unbuilt sites / top-tier or
      // unchained types / non-building / dead ids / off-chain targets (skipped). Exercises the
      // upgradeBuilding accept + skip paths, the Upgrading stash in hashState, and the upgrade-finish
      // flip when the stream feeds the site.
      return {
        kind: 'upgradeBuilding',
        building: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        ...withTarget(UPGRADE_TARGETS[rng.int(UPGRADE_TARGETS.length)]),
      };
    case 32:
      // An upgrade abort at a random id: live upgrade sites (stash restored, site hold discarded,
      // `built` back to ONE - the markers must come off in hashState), plus plain construction sites /
      // built buildings / non-building / dead ids (skipped). Exercises the cancelUpgrade accept + skip
      // paths against the upgradeBuilding rolls above.
      return { kind: 'cancelUpgrade', building: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 36:
      // An equip order at a random id: valid, mismatched-category, unknown and non-equippable goods
      // against slot addresses on and past both ends of the valid band - live settlers (an errand walks
      // out mid-stream), children, jobless, unowned/dead targets. Must hash and replay whether it
      // stamps an errand or validation turns it into a no-op.
      return {
        kind: 'equipGood',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        group: pick(rng, EQUIP_GROUPS),
        slot: rng.int(6) - 1,
        goodType: pick(rng, EQUIP_ORDER_GOODS),
      };
    case 37:
      // The take-off twin: mostly empty-slot skips, an occasional live take-off against the spawn
      // rolls' worn boots/mead (the stow/return legs then run mid-stream).
      return {
        kind: 'unequipGood',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        group: pick(rng, EQUIP_GROUPS),
        slot: rng.int(6) - 1,
      };
    case 38:
      // An assistant-grant flip: valid players (the AssistantGrants carrier created/updated/
      // destroyed, and the dispatch pre-pass then hands gear out mid-stream) + an out-of-range one
      // (skipped, still logged); wearable, non-wearable and unknown goods hit every validation path.
      return {
        kind: 'setAssistantGrant',
        player: pick(rng, OWNERS),
        goodType: pick(rng, EQUIP_ORDER_GOODS),
        enabled: rng.int(2) === 0,
      };
    case 39:
      // A profession change at a random id: valid + unknown jobs, owned/unowned/dead targets.
      return {
        kind: 'setJob',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        jobType: pick(rng, JOB_TYPES),
      };
    case 40:
      // A barracks drill order at two random ids: the handler's skip paths (dead/stale issuer, a woman
      // or child, a house that is not a barracks, another tribe's or side's, a re-issue on the same
      // house) plus the drill rung itself under a fuzzed stream.
      return {
        kind: 'trainSoldier',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        house: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
      };
    case 41:
      // An assistant counter write: valid + out-of-range players and values (the clamp), every kind,
      // and the infinite flag - the carrier lifecycle plus the birth/drill dispatchers and the
      // recruit-arming pass (the sim's one new rng draw) then run under the fuzzed stream.
      return {
        kind: 'setAssistantCounter',
        player: pick(rng, OWNERS),
        counter: pick(rng, [
          'extraWomen',
          'extraMen',
          'trainSoldiers',
          'trainSword',
          'trainSpear',
          'trainBow',
        ] as const),
        value: rng.int(140) - 20,
        infinite: rng.int(4) === 0,
      };
    case 42:
      // An attack-move at a random id: the moveUnit skip paths again, plus the march itself - a walk that
      // keeps the combat drives live, so a fuzzed stream interleaves it with engagement, chases and deaths
      // (the resume-after-the-fight state must hash and replay identically).
      return {
        kind: 'attackMoveUnit',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        x,
        y,
        ...queuedOr(rng),
      };
    case 43:
      // An alarm flip at a random id: the handler's skip paths (dead/stale/non-building/unowned, a type
      // with no garrison, a site) plus defence mode itself - so the claim/release protocol interleaves
      // with demolish, upgrade, job changes and kills under a fuzzed stream.
      return {
        kind: 'setDefenceMode',
        building: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        enabled: rng.int(2) === 0,
      };
    case 44:
      // A worker release at a random id: the posts the stream's case-9 assignments made (a mid-craft
      // producer, a carrier mid-run, a garrison stepping off its tower), plus unposted / child / woman /
      // unowned / dead targets. Exercises the unassignWorker skip paths and the unbind under the stream.
      return { kind: 'unassignWorker', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 45:
      // A diplomacy stance flip on a random directed pair: valid slots mutate the DiplomacyRules
      // singleton mid-stream - flipping who the combat drives may engage - and the out-of-range slot
      // hits the skip path. The table must hash and replay like any state.
      return {
        kind: 'setDiplomacy',
        from: pick(rng, OWNERS),
        to: pick(rng, OWNERS),
        state: pick(rng, ['friend', 'neutral', 'enemy'] as const),
      };
    case 46:
      // An open-chest order from the nucleus band at a preamble chest or a wild id: the walk + clip +
      // hand-out once per wooden chest, then the gone-chest, magical-lock, child, unowned and dead skips,
      // all under the stream's superseding walks and need drives; every other one is Shift-queued.
      return {
        kind: 'openChest',
        entity: (rng.int(NUCLEUS_ID_RANGE) + 1) as Entity,
        chest: rng.int(4) === 0 ? ((rng.int(TARGET_ID_RANGE) + 1) as Entity) : pick(rng, CHEST_IDS),
        ...queuedOr(rng),
      };
    case 47:
      // A paper grant: valid + out-of-range players, mostly the papers the placement rolls spend, sometimes
      // any kind naming any type - the carrier's first-hole fill, trailing trim and destroy-on-empty ride
      // the hash and the save round trip.
      return {
        kind: 'grantPaper',
        player: pick(rng, OWNERS),
        paper:
          rng.int(4) === 0
            ? { kind: pick(rng, PAPER_KINDS), param: pick(rng, [0, ...BUILDING_TYPES]) }
            : pick(rng, FUZZ_PAPERS),
      };
    case 48:
      // A tribute payment on a table no script opened: every slot, in range or not, is a refusal the
      // handler must take without touching state, through the seat branch and the setup one alike.
      return { kind: 'payTribute', player: pick(rng, OWNERS), slot: rng.int(TRIBUTE_SLOT_RANGE) };
    case 49:
      // A school course for a random settler at a random house: no school stands in this stream, so
      // the order is refused before any teardown, whatever the target names.
      return {
        kind: 'learn',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        house: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        target: pick(rng, ['job', 'good'] as const),
        typeId: rng.int(TARGET_ID_RANGE),
      };
    case 50:
      // A seat's own stance change on a random pair: the seat branch holds the declarer to the
      // issuing seat, the handler skips a self pair and an out-of-range slot, and a landed stance
      // flips who the combat drives may engage, as the setup rows of case 45 do.
      return {
        kind: 'declareDiplomacy',
        player: pick(rng, OWNERS),
        other: pick(rng, OWNERS),
        state: pick(rng, ['friend', 'neutral', 'enemy'] as const),
      };
    case 51:
      // A group housing order over nucleus and wild ids, half of them at the preamble's home: at apply
      // time the seat branch drops the members it does not command, and the handler ranks the rest
      // homeless first against the stream's assignHouse and unassignHouse rolls.
      return {
        kind: 'assignHouseGroup',
        members: firstOfEachEntity(
          Array.from({ length: rng.int(GROUP_SIZE_RANGE) }, () => ({
            entity: (rng.int(rng.int(2) === 0 ? NUCLEUS_ID_RANGE : TARGET_ID_RANGE) + 1) as Entity,
          })),
        ),
        house: rng.int(2) === 0 ? NUCLEUS_HOME : ((rng.int(TARGET_ID_RANGE) + 1) as Entity),
      };
    case 52:
      // A group worker order the same way, each member with its own fuzzed job list, half of them at
      // the preamble's home and its one worker slot, against the stream's case-9 posts and case-44
      // releases.
      return {
        kind: 'assignWorkerGroup',
        members: firstOfEachEntity(
          Array.from({ length: rng.int(GROUP_SIZE_RANGE) }, () => ({
            entity: (rng.int(rng.int(2) === 0 ? NUCLEUS_ID_RANGE : TARGET_ID_RANGE) + 1) as Entity,
            jobPriority: Array.from({ length: rng.int(3) }, () => pick(rng, JOB_TYPES)),
          })),
        ),
        building: rng.int(2) === 0 ? NUCLEUS_HOME : ((rng.int(TARGET_ID_RANGE) + 1) as Entity),
      };
    case 53:
      // A wall or gate row, or an unknown one, at a random node: a seat's site, a trusted standing wall
      // or gate, forced over whatever stands there or refused by the placement gate.
      return {
        kind: 'placePalisade',
        gfxIndex: pick(rng, PALISADE_ROWS),
        x,
        y,
        tribe: VIKING,
        ...(rng.int(2) === 0 ? { underConstruction: true } : {}),
        ...(rng.int(2) === 0 ? { owner: pick(rng, OWNERS) } : {}),
        ...(rng.int(4) === 0 ? { force: true } : {}),
        ...(rng.int(4) === 0 ? { hitpoints: rng.int(120) } : {}),
      };
    case 54:
      // A wall tear-down: the preamble run, stream walls and sites, and non-wall or dead ids.
      return { kind: 'demolishPalisade', palisade: wallTarget(rng) };
    case 55:
      // A gate swing: stream gates open and shut over walkers and piles, and every non-gate refusal.
      return { kind: 'setPalisadeGate', palisade: wallTarget(rng), open: rng.int(2) === 0 };
    case 56:
      // A gate cut into the preamble run's centre, or refused anywhere else and for a non-gate row.
      return { kind: 'convertPalisadeGate', palisade: wallTarget(rng), gfxIndex: pick(rng, PALISADE_ROWS) };
    case 57:
      // A vehicle goto at an aimed id ({@link vehicleTarget}): the stream's carts and ships (refused -
      // nobody commands them, the note must hash and replay like any event), the preamble's pinned ship
      // (its trader called aboard), non-vehicle and dead ids (skipped), and both envelope branches of the
      // ownership gate.
      return { kind: 'moveVehicle', vehicle: vehicleTarget(rng), x, y };
    case 58:
      // The stop twin: the preamble's ship under way stops at sea, every other roll is the no-drive skip.
      return { kind: 'stopVehicle', vehicle: vehicleTarget(rng) };
    case 59:
      // An attach at two aimed ids ({@link riderTarget}, {@link vehicleTarget}): a crew-trade settler on a
      // cart or ship (seated, walking to the door, boarding on the next goto), the preamble trader on its
      // own cart or pinned ship, a trade the type refuses, another owner's vehicle, and the wrong-kind and
      // dead ids; every refusal note must hash and replay like the seat itself.
      return {
        kind: 'attachToVehicle',
        entity: riderTarget(rng),
        vehicle: vehicleTarget(rng),
      };
    case 60:
      // The detach twin at an aimed id: a seated rider steps off on the door, the preamble trader lets its
      // cart or ship go, the rest are skips.
      return { kind: 'detachFromVehicle', entity: riderTarget(rng) };
    case 61:
      // Unload people at an aimed id: a crewed vehicle empties, or all but its commander, an empty one
      // and a non-vehicle skip.
      return {
        kind: 'unloadPeople',
        vehicle: vehicleTarget(rng),
        ...(rng.int(2) === 0 ? { keepCommander: true } : {}),
      };
    case 62:
      // A dock order at an aimed id and a random tile: the ships (no commander, or a held point while the
      // crew boards), the carts (not a ship), and every skip; the ring search must replay exactly.
      return { kind: 'dockVehicle', vehicle: vehicleTarget(rng), x, y };
    case 63:
      // A wanted amount on an aimed id: the pinned ship's locked hold, the hold's clamp, the no-carrier
      // note, an uncarriable good.
      return {
        kind: 'setVehicleWanted',
        vehicle: vehicleTarget(rng),
        goodType: pick(rng, [RESOURCE_GOOD, FOOD_GOOD, INVALID_TYPE]),
        amount: rng.int(20) - 2, // a negative ask hits the floor at 0
      };
    case 64:
      // The clear-all twin.
      return { kind: 'clearVehicleWanted', vehicle: vehicleTarget(rng) };
    case 65:
      // A stance on a random id: the guard position moves under a cart as well as a siege engine.
      return {
        kind: 'setVehicleStance',
        vehicle: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        stance: pick(rng, VEHICLE_STANCES),
      };
    case 66:
      // An attack order on a random id at a random unit or tile: a crewed catapult fires and bursts,
      // an uncrewed one refuses, and every other id is the unarmed skip past the target checks.
      return {
        kind: 'attackWithVehicle',
        vehicle: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        target:
          rng.int(2) === 0
            ? { kind: 'entity', entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity }
            : { kind: 'ground', hx: x, hy: y },
      };
    case 67:
      // A board order at an aimed id: an attached rider walks in, which a later goto or attack drives;
      // the preamble trader walks onto its pinned ship.
      return { kind: 'boardVehicle', entity: riderTarget(rng) };
    case 68:
      // A vehicle loaded into a carrier, both aimed: a cart or catapult into a ship, the preamble cart into
      // the pinned ship, and the refusals.
      return {
        kind: 'loadIntoVehicle',
        vehicle: vehicleTarget(rng),
        carrier: vehicleTarget(rng),
      };
    case 69:
      // The unload twin at an aimed id: a carried vehicle set down on its carrier's door, or released on
      // its way.
      return { kind: 'leaveCarrier', vehicle: vehicleTarget(rng) };
    case 70:
      // A recruit weapon veto flip, the grant flip's twin: the AssistantWeaponVetoes carrier created,
      // updated and destroyed under the arming pass on the sword good; every other good is the
      // arms-no-class skip and the out-of-range player the owner refusal.
      return {
        kind: 'setAssistantWeaponVeto',
        player: pick(rng, OWNERS),
        goodType: pick(rng, EQUIP_ORDER_GOODS),
        vetoed: rng.int(2) === 0,
      };
    case 71:
      // A production counter at a random id and good: owned gatherers and craft workers (the counter the
      // rotation and the harvest spend from), plus trades without counters, unknown goods, unowned/dead
      // ids and counts past the unlimited sentinel (refused, still logged).
      return {
        kind: 'setProductionCount',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        goodType: pick(rng, [RESOURCE_GOOD, INVALID_TYPE]),
        count: rng.int(PRODUCTION_UNLIMITED + 2),
      };
    case 72:
      // Debug teleport at a random id and node: live humans land and re-route, the wall rows' blocked
      // nodes push the landing aside, and non-human / dead ids are skipped.
      return { kind: 'debugTeleport', target: (rng.int(TARGET_ID_RANGE) + 1) as Entity, x, y };
    case 73:
      // The flag-follow switch: valid players turn the follow on and off under the fuzzed gatherers, so it
      // moves their flags mid-stream; the out-of-range player is the owner refusal.
      return { kind: 'setAssistantMoveFlags', player: pick(rng, OWNERS), enabled: rng.int(2) === 0 };
    case 74:
      return {
        kind: 'debugSetHealth',
        target: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        percent: pick(rng, [0, 1, 20, 80, 100, 101]),
      };
    case 75:
      // A road site, sometimes the admin tools' finished road a seat is refused.
      return {
        kind: 'placeRoadSite',
        x,
        y,
        tribe: VIKING,
        ...(rng.int(2) === 0 ? { owner: pick(rng, OWNERS) } : {}),
        ...(rng.int(3) === 0 ? { laid: true } : {}),
      };
    case 76:
      // The well-and-hive ground waiver: flips the BioGroundRules singleton, which the placement gate and
      // its memo keys read, so it must hash and replay like any state.
      return { kind: 'setBioGroundWaived', waived: rng.int(2) === 0 };
    case 77:
      // A class's armor order: the fixture's one armor good kept or switched off (the AssistantArmorOrders
      // carrier created and destroyed at default under the arming pass), and lists that are not every
      // armor once or switch off a good outside them (skipped).
      return {
        kind: 'setAssistantArmorOrder',
        player: pick(rng, OWNERS),
        intent: pick(rng, ASSISTANT_ARMING_INTENTS),
        order: pick(rng, ARMOR_ORDERS),
        off: pick(rng, ARMOR_ORDERS),
      };
    case 78:
      // A class's weapon order: the sword class's one fuzz weapon, and lists that are not every class
      // weapon once (skipped).
      return {
        kind: 'setAssistantWeaponOrder',
        player: pick(rng, OWNERS),
        intent: pick(rng, ASSISTANT_ARMING_INTENTS),
        order: pick(rng, WEAPON_ORDERS),
      };
    case 79:
      // The debug eraser at a random id: nodes, bushes and piles go under whoever is bound for them, and
      // every other kind or a dead id is skipped.
      return { kind: 'debugErase', target: (rng.int(TARGET_ID_RANGE) + 1) as Entity };
    case 80:
      // A pin or an unpin at the preamble's trader and ship or any id: the lock's take-over of the hold
      // and the commander slot, the refusals, and the release under the stream's vehicle orders.
      return {
        kind: 'setTradeShip',
        entity: riderTarget(rng),
        ship: rng.int(3) === 0 ? null : vehicleTarget(rng),
      };
    case 81:
      // A group crew order over nucleus and wild ids at an aimed vehicle: the handler seats the members
      // riding nothing first, nearest the door, against the stream's case-59 attaches and case-60
      // detaches; a full vehicle, another owner's and a non-vehicle skip.
      return {
        kind: 'attachToVehicleGroup',
        members: firstOfEachEntity(
          Array.from({ length: rng.int(GROUP_SIZE_RANGE) }, () => ({
            entity: (rng.int(rng.int(2) === 0 ? NUCLEUS_ID_RANGE : TARGET_ID_RANGE) + 1) as Entity,
          })),
        ),
        vehicle: vehicleTarget(rng),
      };
    case 82:
      // The found-families switch: valid players have the assistant house and wed the fuzzed women
      // against the stream's own marry and house orders; the out-of-range player is the owner refusal.
      return { kind: 'setAssistantFoundFamilies', player: pick(rng, OWNERS), enabled: rng.int(2) === 0 };
    case 83:
      // A coin drill: random entity and house ids cover every refusal (no soldier, no barracks, another
      // side's, no free coin, a re-issue) plus the drill rung and its clip events under a fuzzed stream.
      return {
        kind: 'orderCoinDrill',
        entity: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        house: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
      };
    case 84:
      // The storage factor: every store's slot ceiling reads the StorageRules singleton mid-stream; 0 and
      // past the cap are the skip path.
      return { kind: 'setStorageCapacity', factor: rng.int(MAX_STORAGE_CAPACITY_FACTOR + 2) };
    case 85:
      // The paper ban: a ban takes every held paper but a headquarters one mid-stream and makes later
      // grants and chest papers drop; a lift lets them land again.
      return { kind: 'setPapersEnabled', enabled: rng.int(2) === 0 };
    case 86:
      // The debug seat shield: blows, starvation and wild victim searches read it mid-stream; an
      // out-of-range seat is the skip path.
      return { kind: 'debugSetInvulnerable', player: pick(rng, OWNERS), enabled: rng.int(2) === 0 };
    case 87:
      // Frost at a random id: partial chills melt, full ones freeze a body mid-errand and mid-clip, and
      // non-body / dead ids and a zero are skipped.
      return {
        kind: 'debugChill',
        target: (rng.int(TARGET_ID_RANGE) + 1) as Entity,
        points: pick(rng, [0, FROST_FULL / 4, FROST_FULL]),
      };
    case 88:
      // The custom match rules: a patch of one rule, in range or one past either bound (the skip path),
      // with the AI seats now and then; the rules' readers see the singleton change mid-stream.
      return customRulesPatch(rng);
    default:
      throw new Error(`fuzz roll ${roll} has no case: widen the switch or the modulus above`);
  }
}

/** One `setCustomRules` patch for {@link nextCommand}: a single rule at a value from one under its
 *  least to one over its most, and sometimes the AI seats. */
function customRulesPatch(rng: Rng): Command {
  const rule = pick(rng, CUSTOM_RULE_NUMBERS);
  const { least, most } = CUSTOM_RULE_BOUNDS[rule];
  const value = least - 1 + rng.int(most - least + 3);
  const seats = rng.int(2) === 0 ? { aiSeats: [pick(rng, OWNERS)] } : {};
  return { kind: 'setCustomRules', [rule]: value, ...seats };
}

/** A group order's members with each repeated entity after its first dropped, as the parser requires. */
function firstOfEachEntity<M extends { readonly entity: Entity }>(members: readonly M[]): M[] {
  const seen = new Set<Entity>();
  return members.filter(({ entity }) => {
    if (seen.has(entity)) return false;
    seen.add(entity);
    return true;
  });
}

function issuableBySeat(command: Command): command is PlayerCommand {
  return COMMAND_ISSUER[command.kind] === 'seat';
}

/**
 * Submit one generated command the way an untrusted one arrives: JSON round-tripped and parsed, so the
 * per-kind payload contract is fuzzed alongside the handlers. A coin flip decides between a player
 * envelope, which also fuzzes the authority gate's seat branch, and trusted setup, without which the
 * authored-only placement options and the other-owner commands would stop reaching their handlers.
 */
function submit(sim: Simulation, gen: Rng, command: Command): void {
  const seat = gen.int(2) === 0 && issuableBySeat(command);
  const envelope = seat ? playerCommand(FUZZ_SEAT, command) : setupCommand(command);
  sim.enqueue(parseCommandEnvelope(JSON.parse(JSON.stringify(envelope))));
}

/** A kind of person a run makes besides a grown man of a trade: a hero, a monster, one at a stage before
 *  grown, one of his seat's people, a soldier played as his weapon's class. */
type PersonShape = 'hero' | 'monster' | 'staged' | 'seat' | 'armed';
const PERSON_SHAPES: readonly PersonShape[] = ['hero', 'monster', 'staged', 'seat', 'armed'];

interface FuzzRun {
  readonly finalHash: string;
  /** `hashState()` at every CHECKPOINT_EVERY-th tick - localizes a run-twice divergence. */
  readonly checkpoints: readonly string[];
  readonly violations: readonly string[];
  readonly log: readonly LoggedCommand[];
  /** Whether any tick of the run had a civilian holding a shelter claim - the coverage the scripted alarm
   *  buys, pinned so a content or gate change cannot quietly turn the defence half of the stream into a
   *  skip path. */
  readonly sheltered: boolean;
  /** Whether a family moved into a home and whether a wedding finished - the family loop the fuzz home
   *  and woman job exist for. */
  readonly housed: boolean;
  readonly married: boolean;
  /** Whether a footprinted house stood, so the ground-collision gate ran its accept path, pinned like
   *  the latches below. */
  readonly footprintStood: boolean;
  /** Whether the preamble's authored attachment actually took a post - pinned so a gate change cannot
   *  quietly turn every attached spawn in the stream into a refusal. */
  readonly attachedToWork: boolean;
  /** Whether the preamble's crewed catapult loosed a stone - pinned so the siege clip and burst run. */
  readonly catapultFired: boolean;
  /** Whether the ally pair shared a fog mask and a later tick split it - pinned so merge and split run. */
  readonly alliesJoinedAndSplit: boolean;
  /** Whether the preamble's food chest was opened - pinned so a gate change cannot quietly turn every
   *  open-chest order in the stream into a refusal. */
  readonly chestOpened: boolean;
  /** Whether a stream order cut a gate into the preamble run and swung it, pinned like the latches above. */
  readonly gateSwung: boolean;
  /** Whether the harness's own sword veto ever stood as a non-empty list, so the arming pass read a veto
   *  and the random veto rolls land on a good that arms a class rather than all being refused. */
  readonly weaponVetoed: boolean;
  /** The kinds of person the run made beside a grown man of a trade. */
  readonly shapes: ReadonlySet<PersonShape>;
  /** Whether a soldier took up or laid down a weapon of a class while he lived. */
  readonly rearmed: boolean;
  /** Whether the preamble's ship sailed under its trader's pin, so the stream's vehicle orders met the lock
   *  on a voyage as well as at the shore. */
  readonly pinnedShipSailed: boolean;
}

/** Export → parse → restore at a live checkpoint: the restored sim must hash exactly like the live
 *  one and re-export the same bytes. */
function assertSaveRoundTrip(sim: Simulation, liveHash: string, content: ContentSet): void {
  const bytes = serializeSaveGame(exportSaveGame(sim));
  const restored = restoreSimulation(parseSaveGame(JSON.parse(bytes)), { content, map: fuzzMap() });
  if (restored.hashState() !== liveHash) {
    throw new Error(`tick ${sim.tick}: the restored sim hashes differently from the live one`);
  }
  if (serializeSaveGame(exportSaveGame(restored)) !== bytes) {
    throw new Error(`tick ${sim.tick}: the restored sim re-exports different bytes`);
  }
}

/** A fresh sim with {@link PREAMBLE_CHESTS} assembled directly, as a map boot stands its placements
 *  before tick 1: scene input rather than commands, so the replay run assembles them the same way. */
function fuzzSim(seed: number, content: ContentSet): Simulation {
  const sim = new Simulation({ seed, content, map: fuzzMap() });
  for (const spec of PREAMBLE_CHESTS) createChest(sim.world, content, spec);
  return sim;
}

function runFuzz(fuzzSeed: number, ticks: number, opts: { saveRoundTrip?: boolean } = {}): FuzzRun {
  const content = fuzzContent();
  const sim = fuzzSim(fuzzSeed, content);
  // A fixed family nucleus ahead of the stream - a built home and three owned couples-to-be - so the
  // AIMED family rolls (24–26) have eligible targets and the wedding → household → child machinery runs
  // under the fuzz harness. Part of the input by construction (identical for both live runs), and
  // recorded in the log like every command, so replay fidelity covers it too.
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HOME_TYPE, VIKING),
    x: 10,
    y: 10,
    owner: 0,
  });
  for (let i = 0; i < 3; i++) {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: CIVILIST,
      female: true,
      x: 6 + 4 * i,
      y: 6,
      tribe: VIKING,
      owner: 0,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: 0, x: 6 + 4 * i, y: 14, tribe: VIKING, owner: 0 });
  }
  // A settler carrying both authored attachment anchors, so the attach ACCEPT path runs on every seed
  // instead of waiting for the stream to roll one at a valid owner. Fixed input, logged like every
  // command, so replay fidelity covers it.
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, PREAMBLE_WORKSHOP_TYPE, VIKING),
    ...PREAMBLE_WORK_NODE,
    owner: 0,
  });
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: ATTACH_TRADE,
    x: 12,
    y: 12,
    tribe: VIKING,
    owner: 0,
    home: PREAMBLE_HOME_NODE,
    workplace: PREAMBLE_WORK_NODE,
  });
  // The match over the two valid owner slots plus the invalid one: the MatchRules singleton rides the
  // hash and the save round trip under the stream. Declared last, so the pinned attached id above holds;
  // the run ends before the first death check, so nobody is refused.
  sim.enqueueSetup({ kind: 'setMatchParticipants', players: [...OWNERS] });
  // Loose food outside the home - the source the housed women's hoard rung and a child order's haul
  // stage draw from.
  sim.enqueueSetup({ kind: 'dropGood', good: FOOD_GOOD, x: 14, y: 10, amount: 5 });
  // The garrison building the scripted alarm below raises, placed last so the fixed ids above hold.
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, SHELTER_TYPE, VIKING),
    x: 16,
    y: 16,
    owner: 0,
  });
  // A standing owned run of five, the one span a stream gate conversion can take; placed last, so the
  // pinned ids above hold.
  for (const x of PREAMBLE_WALL_XS) {
    sim.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL_GFX,
      x,
      y: PREAMBLE_WALL_ROW,
      tribe: VIKING,
      owner: 0,
    });
  }
  // A catapult and the soldier who crews it, placed last so the pinned ids above hold.
  sim.enqueueSetup({
    kind: 'createVehicle',
    vehicleType: CATAPULT_TYPE,
    ...PREAMBLE_CATAPULT_NODE,
    tribe: VIKING,
    owner: 0,
  });
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: SOLDIER_JOB,
    ...PREAMBLE_GUNNER_NODE,
    tribe: VIKING,
    owner: 0,
  });
  // A footprinted hut through the collision gate, placed last so the pinned ids above hold: the stream
  // rolls one only a few times a run, and its own placements then meet a reserved ring.
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, FOOTPRINTED_TYPE, VIKING),
    ...PREAMBLE_HUT_NODE,
  });
  // A trader with a handcart on a route between two houses, and a small ship moored off the east shore
  // that it pins on the second tick; placed last so the pinned ids above hold.
  for (const node of PREAMBLE_TRADE_HOUSE_NODES) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS_TYPE, VIKING),
      ...node,
      owner: 0,
    });
  }
  sim.enqueueSetup({
    kind: 'createVehicle',
    vehicleType: SHIP_TYPE,
    ...PREAMBLE_SHIP_NODE,
    tribe: VIKING,
    owner: 0,
  });
  sim.enqueueSetup({
    kind: 'createVehicle',
    vehicleType: HANDCART_TYPE,
    ...PREAMBLE_CART_NODE,
    tribe: VIKING,
    owner: 0,
  });
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: TRADER_JOB,
    ...PREAMBLE_TRADER_NODE,
    tribe: VIKING,
    owner: 0,
  });
  // A person of every shape beside a grown man of a trade, placed last so the pinned ids above hold: the
  // stream rolls each only a few times a run, and the swordsman's disarm below runs the rearm path.
  for (const [index, person] of PREAMBLE_PEOPLE.entries()) {
    sim.enqueueSetup({ kind: 'spawnSettler', x: 4 + 2 * index, y: 22, tribe: VIKING, owner: 0, ...person });
  }
  // One unit of the second ally beside player 0 so both naturally meet on the map and merge masks.
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: CIVILIST,
    x: 4,
    y: 20,
    tribe: VIKING,
    owner: ALLY_PAIR[1],
  });
  // An independent generator stream (any fixed derivation of the fuzz seed works - it only must
  // differ from the sim's seed so the two streams aren't trivially correlated).
  const gen = new Rng(fuzzSeed ^ 0x5eed);
  const checkpoints: string[] = [];
  const violations: string[] = [];
  let sheltered = false;
  let housed = false;
  let footprintStood = false;
  let married = false;
  let attachedToWork = false;
  let chestOpened = false;
  let gateSwung = false;
  let weaponVetoed = false;
  let catapultFired = false;
  let alliesJoined = false;
  let alliesJoinedAndSplit = false;
  let pinnedShipSailed = false;
  const shapes = new Set<PersonShape>();
  /** The job each soldier was played as at the last tick, so a change of class while he lives shows. */
  const soldierClasses = new Map<Entity, number | null>();
  let rearmed = false;
  for (let t = 0; t < ticks; t++) {
    // House one nucleus woman and man on the second tick (ids are monotonic: the chests, the home, then
    // the six spawns in order). Not in the preamble: the home's `built` flips within tick 1's system run,
    // AFTER that tick's commands applied, so a tick-1 assignHouse dies on the built gate. Fixed input,
    // logged like every command - replay fidelity covers it.
    if (t % WEAPON_VETO_EVERY === 1) {
      const vetoed = Math.floor(t / WEAPON_VETO_EVERY) % 2 === 0;
      sim.enqueueSetup({ kind: 'setAssistantWeaponVeto', player: FUZZ_SEAT, goodType: SWORD_GOOD, vetoed });
    }
    if (t === 1) {
      sim.enqueueSetup({ kind: 'assignHouse', entity: NUCLEUS_WIFE, house: NUCLEUS_HOME });
      sim.enqueueSetup({ kind: 'assignHouse', entity: NUCLEUS_HUSBAND, house: NUCLEUS_HOME });
      // He proposes: a woman would take the preamble trader, a man with a trade, over a trade-less one.
      sim.enqueueSetup({ kind: 'marry', entity: NUCLEUS_HUSBAND });
    }
    // The last man's walk to the food chest: the accept path on every seed, ahead of the stream's own
    // chest rolls, which then find it gone. Sent again until the chest opens, since a stream order such
    // as a marry roll that weds him can take him off the walk.
    if (!chestOpened && t % CHEST_REORDER_EVERY === 1) {
      sim.enqueueSetup({ kind: 'openChest', entity: CHEST_OPENER, chest: FOOD_CHEST_ID });
    }
    // A child order for the housed wife once her scripted wedding has had time to finish - arms the
    // stock-the-larder → wait-inside → MakingLove → birth stages under the stream's interference (a
    // seed where the wedding hasn't completed just exercises the unmarried skip instead).
    if (t === 150) sim.enqueueSetup({ kind: 'makeChild', entity: NUCLEUS_WIFE, child: 'female' });
    // Raise the alarm on the shelter and on the nucleus home once they stand, so every seed runs the
    // shelter drive and the release pass for real; the stream's own alarm flips (case 43) then interleave
    // with it. The shelter is found by type rather than by a hard-coded id - the preamble's entity order is
    // already load-bearing enough.
    if (t >= ALARM_RAISED_FROM && (t - ALARM_RAISED_FROM) % ALARM_RERAISE_EVERY === 0) {
      for (const e of sim.world.query(Building)) {
        if (sim.world.get(e, Building).buildingType === SHELTER_TYPE) {
          sim.enqueueSetup({ kind: 'setDefenceMode', building: e, enabled: true });
        }
      }
      sim.enqueueSetup({ kind: 'setDefenceMode', building: NUCLEUS_HOME, enabled: true });
    }
    // Order whoever is under cover out for a walk, so the way out and back runs on every seed. Read off
    // the state, logged like every command.
    if (t % COVER_WALK_EVERY === 0) {
      for (const e of sim.world.query(Sheltering, Resting)) {
        sim.enqueueSetup({ kind: 'moveUnit', entity: e, ...COVER_WALK_NODE });
      }
    }
    // Cut a gate into the preamble run and open it, so the stream's own gate swings and wall tear-downs
    // meet a real gate on every seed. Fixed input, logged like every command.
    if (t === 1) {
      sim.enqueueSetup({
        kind: 'convertPalisadeGate',
        palisade: PREAMBLE_GATE_CENTRE,
        gfxIndex: CLOSED_GATE_GFX,
      });
    }
    if (t === 2) sim.enqueueSetup({ kind: 'setPalisadeGate', palisade: PREAMBLE_GATE_CENTRE, open: true });
    // Allied vision on with the ally pair mutual friends from the second tick, then one side hostile at
    // ALLY_SPLIT_TICK, so every seed merges and splits fog masks under the cache verifiers and the save
    // round trip. Fog is set on both ticks so a stream switch to OFF cannot leave the regroup idle.
    // Fixed input, logged like every command.
    const [allyA, allyB] = ALLY_PAIR;
    if (t === 1 || t === ALLY_SPLIT_TICK) {
      sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.RECON_FOG_OF_WAR });
    }
    if (t === 1) {
      sim.enqueueSetup({ kind: 'setAlliedVision', enabled: true });
      sim.enqueueSetup({ kind: 'setDiplomacy', from: allyA, to: allyB, state: 'friend' });
      sim.enqueueSetup({ kind: 'setDiplomacy', from: allyB, to: allyA, state: 'friend' });
    }
    if (t === ALLY_SPLIT_TICK)
      sim.enqueueSetup({ kind: 'setDiplomacy', from: allyB, to: allyA, state: 'enemy' });
    // Crew the preamble catapult and aim it at open ground, so its boarding, clip and burst run under the
    // stream's orders on every seed. Fixed input, logged like every command.
    if (t === 1)
      sim.enqueueSetup({ kind: 'attachToVehicle', entity: PREAMBLE_GUNNER, vehicle: PREAMBLE_CATAPULT });
    if (t === 2) {
      sim.enqueueSetup({
        kind: 'attackWithVehicle',
        vehicle: PREAMBLE_CATAPULT,
        target: { kind: 'ground', ...PREAMBLE_SHOT_NODE },
      });
    }
    // Put the preamble trader on its route with its cart, then pin the ship. Fixed input, logged like
    // every command.
    if (t === 1) {
      sim.enqueueSetup({ kind: 'attachToVehicle', entity: PREAMBLE_TRADER, vehicle: PREAMBLE_CART });
      for (const house of PREAMBLE_TRADE_HOUSES) {
        sim.enqueueSetup({ kind: 'attachTradeHouse', entity: PREAMBLE_TRADER, house });
      }
      const [, importer] = PREAMBLE_TRADE_HOUSES;
      sim.enqueueSetup({
        kind: 'setTradeImport',
        entity: PREAMBLE_TRADER,
        house: importer,
        good: RESOURCE_GOOD,
        on: true,
      });
    }
    if (t === 2 || t === REPIN_TICK) {
      sim.enqueueSetup({ kind: 'setTradeShip', entity: PREAMBLE_TRADER, ship: PREAMBLE_SHIP });
    }
    if (t === UNPIN_TICK) sim.enqueueSetup({ kind: 'setTradeShip', entity: PREAMBLE_TRADER, ship: null });
    if (t === DISARM_TICK)
      sim.enqueueSetup({ kind: 'unequipGood', entity: PREAMBLE_SWORDSMAN, group: 'weapon', slot: 0 });
    if (t === SAIL_TICK)
      sim.enqueueSetup({ kind: 'moveVehicle', vehicle: PREAMBLE_SHIP, ...PREAMBLE_SAIL_NODE });
    if (gen.int(COMMAND_EVERY) === 0) submit(sim, gen, nextCommand(gen, sim.content));
    sim.step();
    if (t === 0) {
      for (const id of PREAMBLE_WALL_IDS) {
        if (!sim.world.has(id, Palisade)) throw new Error(`preamble wall id ${id} drifted`);
      }
      if (!sim.world.has(PREAMBLE_CATAPULT, Vehicle) || !sim.world.has(PREAMBLE_GUNNER, Settler)) {
        throw new Error('preamble catapult or gunner id drifted');
      }
      const traded = PREAMBLE_TRADE_HOUSES.every((house) => sim.world.has(house, Building));
      const vehicles = sim.world.has(PREAMBLE_SHIP, Vehicle) && sim.world.has(PREAMBLE_CART, Vehicle);
      if (!traded || !vehicles || !sim.world.has(PREAMBLE_TRADER, Settler)) {
        throw new Error('preamble trade house, ship, cart or trader id drifted');
      }
    }
    // A per-tick snapshot populates the clone cache, arming the cachesCoherent invariant's stale-clone
    // verifier against any system write that bypassed the tracked seam. A pure read: hashes unaffected.
    sim.snapshot();
    if (violations.length === 0) {
      const v = checkInvariants(sim.world, sim.content, FUZZ_INVARIANTS);
      if (v.length > 0) violations.push(`tick ${sim.tick}: ${v.join('; ')}`);
    }
    if (!sheltered) for (const _ of sim.world.query(Sheltering)) sheltered = true;
    if (!housed) for (const _ of sim.world.query(Residence)) housed = true;
    if (!footprintStood) {
      footprintStood = [...sim.world.query(Building)].some(
        (e) => sim.world.get(e, Building).buildingType === FOOTPRINTED_TYPE,
      );
    }
    if (!married) for (const _ of sim.world.query(Marriage)) married = true;
    // Latched, not read at the end: the stream is free to kill or demolish its way out of the post. The
    // trade check keeps a drifted id from latching on some other settler the stream happened to employ.
    if (!attachedToWork && sim.world.tryGet(ATTACHED_SETTLER, Settler)?.jobType === ATTACH_TRADE) {
      attachedToWork = sim.world.has(ATTACHED_SETTLER, JobAssignment);
    }
    if (!chestOpened) chestOpened = !sim.world.has(FOOD_CHEST_ID, Chest);
    const shared = (sim.fog?.sharedVisionGroups().length ?? 0) > 0;
    if (shared) alliesJoined = true;
    else if (alliesJoined) alliesJoinedAndSplit = true;
    if (!catapultFired) {
      catapultFired = sim.events
        .current()
        .some((ev) => ev.kind === 'projectileLaunched' && ev.shooter === PREAMBLE_GUNNER);
    }
    if (!pinnedShipSailed && sim.world.has(PREAMBLE_SHIP, VehicleDrive)) {
      pinnedShipSailed = sim.world.get(PREAMBLE_SHIP, Vehicle).hauler === PREAMBLE_TRADER;
    }
    if (!gateSwung)
      gateSwung = PREAMBLE_WALL_IDS.some((id) => sim.world.tryGet(id, Palisade)?.gate?.open === true);
    for (const e of sim.world.query(Settler)) {
      const settler = sim.world.get(e, Settler);
      if (sim.world.has(e, Hero)) shapes.add('hero');
      if (sim.world.has(e, Monster)) shapes.add('monster');
      if (sim.world.has(e, Age)) shapes.add('staged');
      if (settler.membership === 'seat') shapes.add('seat');
      if (settler.jobType !== SOLDIER_JOB) continue;
      const played = systems.playedJobOf(sim.world, sim.content, e);
      if (played === SWORD_CLASS) shapes.add('armed');
      const before = soldierClasses.get(e);
      if (before !== undefined && before !== played) rearmed = true;
      soldierClasses.set(e, played);
    }
    if (!weaponVetoed) {
      weaponVetoed = [...sim.world.query(AssistantWeaponVetoes)].some(
        (e) => sim.world.get(e, AssistantWeaponVetoes).goods.length > 0,
      );
    }
    if (sim.tick % CHECKPOINT_EVERY === 0) {
      const hash = sim.hashState();
      checkpoints.push(hash);
      if (opts.saveRoundTrip === true) assertSaveRoundTrip(sim, hash, content);
    }
  }
  // The log is plain data owned by this sim instance - copy the array so it outlives store reuse.
  return {
    finalHash: sim.hashState(),
    checkpoints,
    violations,
    sheltered,
    housed,
    married,
    footprintStood,
    attachedToWork,
    chestOpened,
    gateSwung,
    weaponVetoed,
    catapultFired,
    alliesJoinedAndSplit,
    pinnedShipSailed,
    shapes,
    rearmed,
    log: [...sim.commands.log],
  };
}

/** Nobody walks with the marker of someone inside a building, which keeps him undrawn and out of an enemy's
 *  reach. Not a core invariant, since a save that broke it would no longer load. */
const nobodyWalksIndoors: Invariant = (world) =>
  [...world.query(Resting)]
    .filter((e) => world.has(e, PathRequest) || world.has(e, PathFollow))
    .map((e) => `entity ${e}: walks while inside building ${world.get(e, Resting).at}`);

const FUZZ_INVARIANTS: readonly Invariant[] = [...CORE_INVARIANTS, nobodyWalksIndoors];

/** The per-tick snapshot+verifier pass makes a fuzz run integration-priced; headroom for a loaded box. */
const FUZZ_TIMEOUT_MS = 60_000;

describe('fuzz: randomized command streams stay deterministic, replayable, and invariant-clean', () => {
  for (const seed of FUZZ_SEEDS) {
    it(`seed ${seed}: two live runs are byte-identical and invariant-clean`, {
      timeout: FUZZ_TIMEOUT_MS,
    }, () => {
      // Only run `a` save-round-trips, so the checkpoint equality below additionally proves the
      // export/restore cycle never perturbs the live sim it snapshots.
      const a = runFuzz(seed, TICKS, { saveRoundTrip: true });
      const b = runFuzz(seed, TICKS);
      expect(a.sheltered).toBe(true); // the stream really reached defence mode, not just its skip paths
      expect(a.housed).toBe(true); // and a family really moved into a home
      expect(a.married).toBe(true); // and a wedding really finished
      expect(a.footprintStood).toBe(true); // and a footprinted house really passed the collision gate
      expect(a.attachedToWork).toBe(true); // and the authored attachment really bound, not just refused
      expect(a.chestOpened).toBe(true); // and a chest really opened, not just refused
      expect(a.gateSwung).toBe(true); // and a gate really stood in the wall run and opened
      expect(a.catapultFired).toBe(true); // and a crewed catapult really loosed a stone
      expect(a.alliesJoinedAndSplit).toBe(true); // and allies really shared a fog mask, then split it
      expect(a.weaponVetoed).toBe(true); // and a weapon veto really stood, not just the arms-no-class skip
      expect(a.pinnedShipSailed).toBe(true); // and a pinned ship really sailed, its trader aboard
      expect([...a.shapes].sort()).toEqual([...PERSON_SHAPES].sort()); // every kind of person stood
      expect(a.rearmed).toBe(true); // and a soldier changed class, the rearm path
      expect(a.violations).toEqual([]);
      expect(b.violations).toEqual([]);
      // Checkpoint-wise equality first: on a divergence the failing index names the 50-tick window.
      expect(b.checkpoints).toEqual(a.checkpoints);
      expect(b.finalHash).toBe(a.finalHash);
    });

    it(`seed ${seed}: replaying the recorded log reproduces the final state`, {
      timeout: FUZZ_TIMEOUT_MS,
    }, () => {
      const live = runFuzz(seed, TICKS);
      expect(live.log.length).toBeGreaterThan(0); // the stream actually exercised the command seam
      const replayed = fuzzSim(seed, fuzzContent());
      // The full recorded duration, incl. ticks after the last command.
      stepReplaying(replayed, live.log, TICKS);
      expect(replayed.hashState()).toBe(live.finalHash);
    });
  }
});

function withTarget(target: number | undefined): { target?: number } {
  return target === undefined ? {} : { target };
}
