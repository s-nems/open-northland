import { z } from 'zod';
import { PERSON_STAGES } from '../../catalog/person-identities.js';
import type { MissionButton } from '../../missions/buttons.js';
import type { MissionGoal, MissionResult } from '../../missions/opcodes.js';
import { COUNTER_COMPARISONS } from '../../missions/params.js';
import type { MissionQuestion } from '../../missions/questions.js';
import { Provenance } from '../record.js';
import { MapText } from './strings.js';

/**
 * A map's decoded scripting payload: the `playerdata`/`playermisc`/`specialItems`/`MissionData`
 * sections of its `map.cif` `CStringArray`, or the plaintext `player.inc`/`mission.inc` twins the
 * unpacked mod maps ship. Numeric codes follow the original's `Data/GameSourceIncludes/logicdefines.inc` `#define`
 * tables, which the plaintext `#PLAYER_TYPE_*`/`#TRIBE_TYPE_*`/`#PLAYER_COLOR_ID_*` macros resolve
 * through; packed `map.cif`s store the resolved numbers.
 */

/** The original's player colours by name; a colour's `PLAYER_COLOR_ID_*` code is its index. */
export const MAP_PLAYER_COLORS = [
  'blue',
  'red',
  'yellow',
  'cyan',
  'green',
  'purple',
  'grey',
  'orange',
  'neon',
  'black',
] as const;
/** How many player-colour ids the original defines (`PLAYER_COLOR_ID_MAXIMUM`): ids are `0..9`. */
export const MAP_PLAYER_COLOR_COUNT = MAP_PLAYER_COLORS.length;

/**
 * Every player (team) colour the game draws by name, slot order = colour id: the original's ten, then
 * 14 extras the asset pipeline tones (`PLAYER_COLORS` in `@open-northland/formats`). Blue is the
 * human player's default.
 */
export const PLAYER_COLOR_NAMES = [
  ...MAP_PLAYER_COLORS,
  'spring',
  'teal',
  'azure',
  'indigo',
  'magenta',
  'pink',
  'maroon',
  'navy',
  'khaki',
  'brown',
  'forest',
  'plum',
  'white',
  'lavender',
] as const;

/** Original behavior: the tribe a `sethuman` name no table holds reads as. It has no people, so nothing
 *  draws its humans. */
export const NO_PEOPLE_TRIBE = 0;

/** The `TRIBE_TYPE_HUMAN_*` codes of the two humanoid monster tribes a roster row can name. */
export const WERESNAKE_TRIBE = 5;
export const WEREWOLF_TRIBE = 6;

/** The `TRIBE_TYPE_HUMAN_*` codes of the civilizations a roster row can name: viking 1, frank 2,
 *  byzantine 3, saracen 4 and egypt 7, in code order. The rest of the range is the two monsters. */
export const CIVILIZATION_TRIBES: readonly number[] = [1, 2, 3, 4, 7];
/** The civilization a launch offers first when it lets the person choose: viking. */
export const RECOMMENDED_CIVILIZATION_TRIBE = 1;

export function isCivilizationTribe(
  tribe: number,
  rows?: readonly { readonly typeId?: number | undefined; readonly kind?: string | undefined }[],
): boolean {
  const row = rows?.find((each) => each.typeId === tribe);
  return row?.kind === undefined ? CIVILIZATION_TRIBES.includes(tribe) : row.kind === 'civilization';
}

/** Whether `tribe` is playable as a civilization: a built-in one or a map's custom people. */
export function isPlayableTribe(tribe: number, additional: readonly number[] = []): boolean {
  return isCivilizationTribe(tribe) || additional.includes(tribe);
}

/**
 * One `player <slot> <type> <tribe> <colorId>` roster row. `type` is `PLAYER_TYPE_HUMAN 1` (a seat a
 * person may take), `PLAYER_TYPE_AI 2` (script-driven), or `PLAYER_TYPE_NONE 0` (closed); `tribeId` is the `TRIBE_TYPE_HUMAN_*` code
 * (1 viking … 7 egypt) and `colorId` a {@link PLAYER_COLOR_NAMES} index: the `PLAYER_COLOR_ID_*` code
 * (0 blue … 9 black) for the original's ten, past them a colour only this game draws.
 */
export const MapPlayerSlot = z.strictObject({
  /** 0-based player slot id - the same key `StaticObjects` placements and diplomacy rows use. */
  player: z.number().int().nonnegative(),
  type: z.enum(['none', 'human', 'ai']),
  tribeId: z.number().int().positive(),
  colorId: z
    .number()
    .int()
    .min(0)
    .max(PLAYER_COLOR_NAMES.length - 1),
  /** The slot's authored display name (`playermisc` `nametribe` string id resolved against each of the
   *  map's string tables), when the map ships one. */
  name: MapText.optional(),
});
export type MapPlayerSlot = z.infer<typeof MapPlayerSlot>;

/** One `diplomacy <from> <to> <state>` row (`DIPLOMACY_STATE_*`: 1 friend, 2 neutral, 3 enemy).
 *  Directed - maps author both directions and they can differ. */
export const MapDiplomacy = z.strictObject({
  from: z.number().int().nonnegative(),
  to: z.number().int().nonnegative(),
  state: z.enum(['friend', 'neutral', 'enemy']),
});
export type MapDiplomacy = z.infer<typeof MapDiplomacy>;

/**
 * One `[playermisc]` `relationnotchangeable`/`relationhide`/`relationhidedetails <a> <b>` row. Each
 * flags the pair in both directions in the original's loader:
 * `notChangeable` locks both stances, `hide` locks them and drops each player from the other's
 * diplomacy window, and `hideDetails` leaves the other player without a page there to change a stance on.
 */
export const MapRelationFlag = z.strictObject({
  kind: z.enum(['notChangeable', 'hide', 'hideDetails']),
  a: z.number().int().nonnegative(),
  b: z.number().int().nonnegative(),
});
export type MapRelationFlag = z.infer<typeof MapRelationFlag>;

/** The `[playermisc]` line each relation flag is read from and written as. */
export const MAP_RELATION_FLAG_KEYS = {
  notChangeable: 'relationnotchangeable',
  hide: 'relationhide',
  hideDetails: 'relationhidedetails',
} as const satisfies Readonly<Record<MapRelationFlag['kind'], string>>;

/** One raw script line kept lossless: its key/opcode and the raw value tokens, file order preserved. */
export const MapScriptLine = z.strictObject({
  key: z.string(),
  values: z.array(z.string()).default([]),
});
export type MapScriptLine = z.infer<typeof MapScriptLine>;

/** A script line no row was made of, with the lower-cased name of the section it stood in. */
export const MapSectionLine = MapScriptLine.extend({ section: z.string() });
export type MapSectionLine = z.infer<typeof MapSectionLine>;

/** The sections whose `misc` lines the game reads a seat's name and flags from. Every other section's
 *  lines are kept and read by nothing. */
export const MAP_SEAT_LINE_SECTIONS: ReadonlySet<string> = new Set(['playermisc', 'playerdata']);

/** The `misc` lines of `script` with key `key` that stand in a section the game reads seat lines from. */
export function mapSeatLines(
  script: { readonly misc: readonly MapSectionLine[] },
  key: string,
): MapSectionLine[] {
  return script.misc.filter((line) => line.key === key && MAP_SEAT_LINE_SECTIONS.has(line.section));
}

/**
 * One `[multiplayer]` `playeroption <slot> <type…>` row: which `PLAYER_TYPE_*` values the lobby
 * offers for the slot (`none` = closed). This is the seat-eligibility table, so a slot authored `ai`
 * in `playerdata` is still human-seatable when its options include `human`.
 */
export const MapMultiplayerSlot = z.strictObject({
  player: z.number().int().nonnegative(),
  allowed: z.array(z.enum(['human', 'ai', 'none'])),
  /** A map document's seat nobody takes may not stand idle; no `playeroption` line says it. */
  noIdle: z.literal(true).optional(),
});
export type MapMultiplayerSlot = z.infer<typeof MapMultiplayerSlot>;

/** The `[multiplayer]` section: per-slot lobby options, `playerhideinmenu` slots the lobby never
 *  lists, and `playerfixcolors` locking the authored colours. Unknown lines stay lossless in `other`. */
export const MapMultiplayer = z.strictObject({
  slotOptions: z.array(MapMultiplayerSlot).default([]),
  hiddenSlots: z.array(z.number().int().nonnegative()).default([]),
  fixedColors: z.boolean().optional(),
  other: z.array(MapScriptLine).default([]),
});
export type MapMultiplayer = z.infer<typeof MapMultiplayer>;

/**
 * One `MissionData` trigger; maps repeat the section, one per trigger. Each `goal`/`result` keeps its
 * quoted opcode and raw args verbatim, and lines outside that grammar land in `other`.
 */
export const MapMission = z.strictObject({
  /** The author's `debuginfo` label, the trigger's working name. */
  debugName: z.string().optional(),
  /** `description <stringId>` - the goal text shown to the player (`-1` = none). */
  descriptionStringId: z.number().int().optional(),
  /** That goal text, resolved against the map's string table when the id names a string. */
  description: z.string().optional(),
  active: z.boolean().optional(),
  visible: z.boolean().optional(),
  /** `successfullif <n>` - how many of the trigger's goals must hold. */
  successfullIf: z.number().int().optional(),
  goals: z.array(MapScriptLine).default([]),
  results: z.array(MapScriptLine).default([]),
  other: z.array(MapScriptLine).default([]),
});
export type MapMission = z.infer<typeof MapMission>;

/** How many special-item kinds the engine names (`SPECIAL_ITEM_TYPE_MAXIMUM`): kinds are `1..7`. */
export const MAP_SPECIAL_ITEM_KIND_COUNT = 7;

/**
 * One `[specialItems]` `add <player> <kind> [<houseType>]` row: a paper the player starts the map with.
 * `kind` is the `SPECIAL_ITEM_TYPE_*` code as the shipped `logicdefines.inc` resolves it (1 indulgence,
 * 2 place any house, 3 place the named house); `param` is the `HOUSE_TYPE_*` code a kind names, 0 otherwise.
 */
export const MapSpecialItem = z.strictObject({
  player: z.number().int().nonnegative(),
  kind: z.number().int().min(1).max(MAP_SPECIAL_ITEM_KIND_COUNT),
  param: z.number().int().nonnegative(),
});
export type MapSpecialItem = z.infer<typeof MapSpecialItem>;
/** The `param` of a paper whose kind names nothing. */
export const MAP_SPECIAL_ITEM_NO_PARAM = 0;

/** One `[misc_humannames]` `setname <humanId> <stringId>` row: the first placed human carrying the
 *  mission object id is named after the map's own string. */
export const MapHumanName = z.strictObject({
  humanId: z.number().int(),
  stringId: z.number().int(),
});
export type MapHumanName = z.infer<typeof MapHumanName>;

/**
 * One `[misc_humangraphics]` `setpalette <humanId> "<recipe>"` row: a `randompalette.ini` recipe, by its
 * lower-cased name, laid over the palettes of every human placed with the mission object id.
 */
export const MapHumanPalette = z.strictObject({
  humanId: z.number().int(),
  recipe: z.string(),
});
export type MapHumanPalette = z.infer<typeof MapHumanPalette>;

/** Autonomous computer-player capabilities controlled by `[AIData]` module switches. */
export const ComputerModuleId = z.enum([
  'collectResources',
  'guideBuild',
  'homeExpansion',
  'houseBuild',
  'houseUpgrade',
  'military',
  'roadBuild',
]);
export type ComputerModuleId = z.infer<typeof ComputerModuleId>;
/** The capabilities a module of the computer player runs under; no module runs under `houseUpgrade`. */
export const GATED_COMPUTER_MODULES: readonly ComputerModuleId[] = ComputerModuleId.options.filter(
  (id) => id !== 'houseUpgrade',
);

/** How many condition slots a seat's program may declare: the loader refuses a slot at or past this. */
export const MAP_AI_CONDITION_SLOTS = 100;
/** The most condition slots one `OnConditions` line combines. */
export const MAP_AI_COMBINED_CONDITIONS = 10;
/** The civilian men a seat breeds towards when its script sets no `AI_UnitLimit`. Original behavior. */
export const MAP_AI_DEFAULT_UNIT_LIMIT = 80;
/** The game ticks in a second, which a program's times count in: the loader's conversion of authored
 *  seconds, and the simulation's own rate. */
export const MAP_AI_TICKS_PER_SECOND = 12;
/** The cap of `AI_MaxUnitLimit`, of a task's soldiers and of a tower crew that sets none. */
export const MAP_AI_NO_CAP = 0;
/** The priority of a task that never runs. */
export const MAP_AI_INACTIVE_PRIORITY = 0;
/** The vehicle type of a landing that takes any ship. */
export const MAP_AI_ANY_VEHICLE = 0;

/** The casualty tallies an `onCasualties` condition reads: the player's people who died, its soldiers
 *  who died, the people it killed. */
export const MAP_AI_CASUALTY_TALLIES = ['humansDied', 'soldiersDied', 'humansKilled'] as const;

const mapPoint = z.number().int();
const slot = z.number().int().nonnegative().lt(MAP_AI_CONDITION_SLOTS);
/** A condition slot reference on a task or an `OnConditions` line: a slot, or one of the loader's
 *  two fixed answers (100000 always, 100001 never); anything else never holds. */
const conditionRef = z.number().int().nonnegative();

/**
 * One `AI_SetCondition_*` line of a seat's `[AIData]` program (`docs/formats/MISSIONS.md`, AI data).
 * A `sticky` condition stays active once it has held; `ticks` fields are the loader's converted
 * values (minutes times 720, seconds times 12). A `player` of 20 on a range condition means any player.
 */
export const MapAiCondition = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('true'), slot }),
  z.strictObject({ kind: z.literal('onTime'), slot, ticks: z.number().int().nonnegative() }),
  z.strictObject({
    kind: z.literal('onConditions'),
    slot,
    sticky: z.boolean(),
    /** The combinator: 1 all of, 2 any of, 3 not the one, 4 either of two; another value never holds. */
    mode: z.number().int(),
    slots: z.array(conditionRef).max(MAP_AI_COMBINED_CONDITIONS),
  }),
  z.strictObject({
    kind: z.literal('onConditionChangeDelayed'),
    slot,
    sticky: z.boolean(),
    source: slot,
    /** Which change of `source` the delay counts from: its activation, or its deactivation. */
    onActivation: z.boolean(),
    delayTicks: z.number().int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal('onDiplomacyChange'),
    slot,
    sticky: z.boolean(),
    from: z.number().int(),
    to: z.number().int(),
    state: z.number().int(),
  }),
  z.strictObject({
    kind: z.literal('onCreatureInRange'),
    slot,
    sticky: z.boolean(),
    x: mapPoint,
    y: mapPoint,
    range: z.number().int().nonnegative(),
    player: z.number().int(),
    enemiesOnly: z.boolean(),
    soldiersOnly: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('onHouseInRange'),
    slot,
    sticky: z.boolean(),
    x: mapPoint,
    y: mapPoint,
    range: z.number().int().nonnegative(),
    player: z.number().int(),
    enemiesOnly: z.boolean(),
    /** The engine house type the house must be, or 0 for any. */
    houseType: z.number().int(),
    finishedOnly: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('onPlayerSeen'),
    slot,
    sticky: z.boolean(),
    seer: z.number().int(),
    seen: z.number().int(),
  }),
  z.strictObject({ kind: z.literal('onPlayerDead'), slot, player: z.number().int() }),
  z.strictObject({
    kind: z.literal('onNumberOfSoldiers'),
    slot,
    sticky: z.boolean(),
    count: z.number().int(),
    player: z.number().int(),
  }),
  z.strictObject({ kind: z.literal('onExternal'), slot, raised: z.boolean() }),
  z.strictObject({
    kind: z.literal('onTimer'),
    slot,
    delayTicks: z.number().int(),
    activeTicks: z.number().int(),
    inactiveTicks: z.number().int(),
  }),
  // Conditions of our own, which no `AI_SetCondition_*` line of the original gives.
  /** `victim` was struck by `attacker`: the attacked-by mark, which never clears. */
  z.strictObject({
    kind: z.literal('onPlayerAttacked'),
    slot,
    victim: z.number().int(),
    attacker: z.number().int(),
  }),
  /** `player`'s own stock of `good` (a `GOOD_TYPE_*` code) reaches `amount`, as `GoodsGlobal` counts it. */
  z.strictObject({
    kind: z.literal('onGoods'),
    slot,
    sticky: z.boolean(),
    player: z.number().int(),
    good: z.number().int(),
    amount: z.number().int().nonnegative(),
  }),
  /** `player`'s people reach `count`, as `Population` counts them. */
  z.strictObject({
    kind: z.literal('onPopulation'),
    slot,
    sticky: z.boolean(),
    player: z.number().int(),
    count: z.number().int(),
  }),
  /** `player`'s casualty tally since the map's start reaches `count`. */
  z.strictObject({
    kind: z.literal('onCasualties'),
    slot,
    sticky: z.boolean(),
    player: z.number().int(),
    tally: z.enum(MAP_AI_CASUALTY_TALLIES),
    count: z.number().int().nonnegative(),
  }),
  /** The script counter at index `counter` compares to `value` as `comparison` asks. */
  z.strictObject({
    kind: z.literal('onCounter'),
    slot,
    sticky: z.boolean(),
    counter: z.number().int().nonnegative(),
    comparison: z.enum(COUNTER_COMPARISONS),
    value: z.number().int(),
  }),
  /** The seat's soldiers inside the range number at least `ownPct` percent of the enemy soldiers there. */
  z.strictObject({
    kind: z.literal('onForceInRange'),
    slot,
    sticky: z.boolean(),
    x: mapPoint,
    y: mapPoint,
    range: z.number().int().nonnegative(),
    ownPct: z.number().int().positive(),
  }),
  /** Holds from a tick drawn once, uniformly from `minTicks` to `maxTicks` after the map's start, both
   *  included, and stays held. */
  z.strictObject({
    kind: z.literal('onRandomTime'),
    slot,
    minTicks: z.number().int().nonnegative(),
    maxTicks: z.number().int().nonnegative(),
  }),
  /** `player` owns no standing building whose type can raise defence mode, as `DefenceDied` reads it. */
  z.strictObject({ kind: z.literal('onDefenceless'), slot, sticky: z.boolean(), player: z.number().int() }),
  /** A person or vehicle of a seat `player` stands as an enemy to is within `range` of a building of
   *  `player`, as `FindHousesByPlayersMM` measures; only fighters with `soldiersOnly`. */
  z.strictObject({
    kind: z.literal('onEnemyNearBuildings'),
    slot,
    sticky: z.boolean(),
    player: z.number().int(),
    range: z.number().int().nonnegative(),
    soldiersOnly: z.boolean(),
  }),
]);
export type MapAiCondition = z.infer<typeof MapAiCondition>;

const soldierTask = {
  priority: z.number().int(),
  condition: conditionRef,
  x: mapPoint,
  y: mapPoint,
  range: z.number().int().nonnegative(),
  /** The soldiers the task takes: at least `min` or none, at most `max` (0 for no cap). */
  min: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
};

/**
 * One `AI_MainTask_*` line of a seat's `[AIData]` program (`docs/formats/MISSIONS.md`, AI data).
 * `condition` is the slot that switches the task on. `AI_MainTask_BuildHouse` names its house by
 * a string the corpus never writes, and is not extracted.
 */
export const MapAiTask = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('defend'), ...soldierTask }),
  z.strictObject({
    kind: z.literal('attack'),
    ...soldierTask,
    /** Where a scattered band regroups before it goes in again. */
    rallyX: mapPoint,
    rallyY: mapPoint,
    /** The `MILITARY_MODE_*` stance the attackers are given. */
    stance: z.number().int(),
  }),
  z
    .strictObject({
      kind: z.literal('createCreatures'),
      priority: z.number().int(),
      condition: conditionRef,
      tribe: z.number().int(),
      /** The job of the profession a person is made in; a monster names its species and no job. */
      job: z.number().int().optional(),
      /** The weapon good a soldier holds beside his profession's job; a lowered task alone names it. */
      weaponGood: z.number().int().optional(),
      /** A person's stage and a woman's sex beside the civilian's job; a lowered task alone names them. */
      stage: z.enum(PERSON_STAGES).optional(),
      female: z.literal(true).optional(),
      /** `heroes[].typeId` of the hero beside the hero profession's job; a lowered task alone names it. */
      hero: z.number().int().optional(),
      /** `species[].typeId` of a monster; a lowered task alone names it. */
      species: z.number().int().optional(),
      /** Of the people its tribe names rather than of the seat's (`figureMembership`); a lowered task alone
       *  names it. */
      pinned: z.literal(true).optional(),
      /** The `randompalette.ini` recipes of the people group the task puts what it makes in; a lowered
       *  task alone names them. */
      palettes: z.array(z.string()).optional(),
      x: mapPoint,
      y: mapPoint,
      missionId: z.number().int(),
      count: z.number().int().nonnegative(),
      once: z.boolean(),
    })
    .refine(({ job, species }) => (job === undefined) !== (species === undefined), {
      message: 'makes a person of a job or a monster of a species, exactly one of them',
    }),
  z.strictObject({
    kind: z.literal('changeDiplomacy'),
    priority: z.number().int(),
    condition: conditionRef,
    player: z.number().int(),
    state: z.number().int(),
  }),
  z.strictObject({ kind: z.literal('selfDestroyPlayer'), condition: conditionRef }),
  // Tasks of our own, which act each time their condition turns on; priority 0 never runs.
  /** Turns the listed computer player modules on or off. */
  z.strictObject({
    kind: z.literal('setComputerModules'),
    priority: z.number().int(),
    condition: conditionRef,
    modules: z.array(ComputerModuleId),
    enabled: z.boolean(),
  }),
  /** Switches the mission at index `mission` of the script on. */
  z.strictObject({
    kind: z.literal('activateMission'),
    priority: z.number().int(),
    condition: conditionRef,
    mission: z.number().int().nonnegative(),
  }),
  // Soldier tasks of our own, which last while their condition holds as Defend and Attack do.
  /** Attacks `player`'s building nearest the rally point, then the next, then its people. */
  z.strictObject({
    kind: z.literal('attackPlayer'),
    priority: z.number().int(),
    condition: conditionRef,
    player: z.number().int(),
    min: z.number().int().nonnegative(),
    max: z.number().int().nonnegative(),
    rallyX: mapPoint,
    rallyY: mapPoint,
    /** The `MILITARY_MODE_*` stance the attackers are given. */
    stance: z.number().int(),
  }),
  /** Gathers a band at the rally point, sails it on a ship of `vehicleType` (0 any) moored empty there to
   *  the shore point `landX`, `landY`, sets it ashore and attacks the range. */
  z.strictObject({
    kind: z.literal('landing'),
    ...soldierTask,
    rallyX: mapPoint,
    rallyY: mapPoint,
    vehicleType: z.number().int().nonnegative(),
    landX: mapPoint,
    landY: mapPoint,
    /** The `MILITARY_MODE_*` stance the band is given. */
    stance: z.number().int(),
  }),
  /** Keeps `count` buildings of `houseType`'s upgrade line standing or going up inside the range, one
   *  site ordered for each missing. */
  z.strictObject({
    kind: z.literal('buildHouse'),
    priority: z.number().int(),
    condition: conditionRef,
    houseType: z.number().int(),
    x: mapPoint,
    y: mapPoint,
    range: z.number().int().nonnegative(),
    count: z.number().int().positive(),
  }),
  /** Walks a band through `points` in order and round again, standing `pauseTicks` at each. */
  z.strictObject({
    kind: z.literal('patrol'),
    priority: z.number().int(),
    condition: conditionRef,
    points: z.array(z.strictObject({ x: mapPoint, y: mapPoint })).min(1),
    min: z.number().int().nonnegative(),
    max: z.number().int().nonnegative(),
    /** The `MILITARY_MODE_*` stance the band is given. */
    stance: z.number().int(),
    pauseTicks: z.number().int().nonnegative(),
  }),
  /** Keeps `archers` men on each of the seat's finished towers, spread over its fighters' posts, or every
   *  post for 0, in peace too, and keeps them there once calm. */
  z.strictObject({
    kind: z.literal('manTowers'),
    priority: z.number().int(),
    condition: conditionRef,
    archers: z.number().int().nonnegative(),
  }),
]);
export type MapAiTask = z.infer<typeof MapAiTask>;

/** Authored control switches and map-AI tasks for one player. Indexed house-build and
 *  house-upgrade switches are not decoded. */
export const MapAiSeat = z.strictObject({
  player: z.number().int().nonnegative(),
  /** `AI_Disable`: disables both map AI and the autonomous computer player. */
  allDisabled: z.boolean(),
  /** `HAI_Disable`: disables the entire computer player, including future capabilities. */
  computerDisabled: z.boolean(),
  /** Individual `HAI_Disable<Module>` switches; independent of the master switches. */
  disabledComputerModules: z.array(ComputerModuleId),
  /** `AI_UnitLimit`: the civilian men the scripted handler breeds towards; absent,
   *  {@link MAP_AI_DEFAULT_UNIT_LIMIT}. */
  unitLimit: z.number().int().optional(),
  /** `AI_MaxUnitLimit`: the population it stops breeding at; 0 for no cap. */
  maxUnitLimit: z.number().int().optional(),
  /** `AI_SoldiersDefaultPosition`: where the seat's soldiers stand when no task takes them. */
  defaultPosition: z
    .strictObject({ x: mapPoint, y: mapPoint, range: z.number().int().nonnegative() })
    .optional(),
  conditions: z.array(MapAiCondition).default([]),
  tasks: z.array(MapAiTask).default([]),
});
export type MapAiSeat = z.infer<typeof MapAiSeat>;

/** One `[misc_tradeagreement]` `tradeagreement <houseId> <give> <n> <take> <m>` row: at the houses
 *  placed with mission object id `missionId`, a visiting trader hands over `giveAmount` of `giveGood`
 *  for `takeAmount` of `takeGood`. Goods are `GOOD_TYPE_*` codes, the `GoodType.typeId`s. */
export const MapTradeAgreement = z.strictObject({
  missionId: z.number().int(),
  giveGood: z.number().int().nonnegative(),
  giveAmount: z.number().int().nonnegative(),
  takeGood: z.number().int().nonnegative(),
  takeAmount: z.number().int().nonnegative(),
});
export type MapTradeAgreement = z.infer<typeof MapTradeAgreement>;

/** The most trade agreements one map registers; the game drops the rows past it (reading: the merchant
 *  array holds 60). */
export const MAP_TRADE_AGREEMENTS_MAX = 60;

/** How many `good amount` pairs one `goalwonwhengoods` row holds; the original reads no more. */
export const MAP_GOAL_GOODS_MAX = 8;
/** How many rows `[misc_multiplayer_goals]` holds: the original keeps twenty slots and fills the first
 *  with its own "lose once dead" goal, so a map authors at most nineteen. */
export const MAP_MULTIPLAYER_GOALS_MAX = 19;

/**
 * One `[misc_multiplayer_goals]` row (`docs/formats/MISSIONS.md`, "Multiplayer goals"):
 * `goalwonwhengoods <good> <amount>…` (`goods`), `goalwonwheninhabitants <count> <soldiers>`
 * (`inhabitants`), `goalwonbymission` and `goallostbymission`. Goods are `GOOD_TYPE_*` codes.
 */
export const MapMultiplayerGoal = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('goods'),
    goods: z
      .array(z.strictObject({ good: z.number().int(), amount: z.number().int() }))
      .max(MAP_GOAL_GOODS_MAX),
  }),
  z.strictObject({ kind: z.literal('inhabitants'), count: z.number().int(), soldiers: z.boolean() }),
  z.strictObject({ kind: z.literal('wonByMission') }),
  z.strictObject({ kind: z.literal('lostByMission') }),
]);
export type MapMultiplayerGoal = z.infer<typeof MapMultiplayerGoal>;

/**
 * Whether a multiplayer match adds the last-one-standing goal to its goal table: no rule declares a
 * player won and no row counts goods or people, so the seats left standing win once every rival is
 * out, and a seat a rule declares lost is out. The map format promises this default (MAP-FORMAT.md
 * "How a match ends"). Original behavior: such a match goes on with nobody able to win.
 */
export function addsLastStanding(
  goals: readonly { readonly kind: MapMultiplayerGoal['kind'] }[],
  declaresWin: boolean,
): boolean {
  const counts = goals.some((goal) => goal.kind === 'goods' || goal.kind === 'inhabitants');
  return !declaresWin && !counts;
}

/** The weather kinds a map's `[misc_weather]` section can lay down; scripts write only rain and snow. */
const MAP_WEATHER_KINDS = ['rain', 'snow', 'sand'] as const;
/** The original's full weather density; an authored value outside `0..` this is clamped where it applies. */
export const MAP_WEATHER_DENSITY_FULL = 10000;

const MapWeatherNode = z.strictObject({ hx: z.number().int(), hy: z.number().int() });

/**
 * One `[misc_weather]` `set<kind>rectangle <x1> <y1> <x2> <y2> <density>` row in half-cell nodes, the
 * lattice script `SetWeather` points use. The corners are ordered as the original orders them, and the
 * density stays as authored on the `0..`{@link MAP_WEATHER_DENSITY_FULL} scale.
 */
export const MapWeatherRectangle = z.strictObject({
  weather: z.enum(MAP_WEATHER_KINDS),
  min: MapWeatherNode,
  max: MapWeatherNode,
  density: z.number().int(),
});
export type MapWeatherRectangle = z.infer<typeof MapWeatherRectangle>;

/** The whole decoded script: `misc` keeps every `playermisc` line and the lines of the other script
 *  sections that made no row, and `missions` stays in authored order. */
export const MapScript = z.strictObject({
  players: z.array(MapPlayerSlot).default([]),
  diplomacy: z.array(MapDiplomacy).default([]),
  /** The `[playermisc]` relation rows, in file order. */
  relationFlags: z.array(MapRelationFlag).default([]),
  /** The `[AIData]` seat toggles, one row per player the section names. */
  ai: z.array(MapAiSeat).default([]),
  /** The `[multiplayer]` lobby table, when the map ships one. */
  multiplayer: MapMultiplayer.optional(),
  /** The `[misc_multiplayer_goals]` rows in file order, when the map ships the section. */
  multiplayerGoals: z.array(MapMultiplayerGoal).max(MAP_MULTIPLAYER_GOALS_MAX).optional(),
  /** The `[specialItems]` starting papers, in authored order. */
  specialItems: z.array(MapSpecialItem).default([]),
  permissions: z
    .array(
      z.strictObject({
        player: z.number().int().nonnegative(),
        tribe: z.number().int().nonnegative(),
        kind: z.enum(['job', 'house', 'good']),
        typeId: z.number().int().nonnegative(),
        allowed: z.boolean(),
      }),
    )
    .optional(),
  misc: z.array(MapSectionLine).default([]),
  /** The `[misc_humannames]` rows in file order, when the map ships the section. */
  humanNames: z.array(MapHumanName).default([]),
  /** The `[misc_humangraphics]` rows in file order, when the map ships the section. */
  humanPalettes: z.array(MapHumanPalette).default([]),
  /** The `[misc_tradeagreement]` rows in file order, when the map ships the section. */
  tradeAgreements: z.array(MapTradeAgreement).default([]),
  /** The `[misc_weather]` rectangles in file order, applied at map load before any script write. */
  weather: z.array(MapWeatherRectangle).default([]),
  missions: z.array(MapMission).default([]),
  source: Provenance.optional(),
});
export type MapScript = z.infer<typeof MapScript>;
/** A script's rows apart from its rules, which a decoded original and a lowered document hold alike. */
export type MapScriptRows = Omit<MapScript, 'missions'>;
/** A rule as the world build reads it: a `[MissionData]` trigger's header, and its conditions and
 *  actions as the goals and results the game runs. */
export type LoweredRule = Omit<MapMission, 'goals' | 'results'> & {
  readonly goals: MissionGoal[];
  readonly results: MissionResult[];
  /** The counter, by its place in the script's counters, whose live value the goal text's first `%d`
   *  prints. */
  readonly descriptionCounter?: number;
  /** The seconds from the mission's activation whose time left the goal text's `%t` prints. */
  readonly descriptionCountdown?: number;
  /** The one player whose mission window lists the goal text; absent, every player's does. */
  readonly descriptionPlayer?: number;
};
/** A script as the world build reads it: the rows of a map's script document, its rules lowered, and
 *  the start value of each of its counters, absent for none. The first `sharedCounters` of them are the
 *  ones the map's main script shares with its sub-maps, at the same places in each of their scripts.
 *  `options` are the counters whose start the player picks, absent for none. */
export type LoweredMapScript = MapScriptRows & {
  readonly missions: LoweredRule[];
  readonly counters?: number[];
  readonly sharedCounters?: number;
  readonly options?: readonly LoweredMapOption[];
  /** The buttons a rule may show a seat, by the index its lines name; absent for none. */
  readonly buttons?: readonly MissionButton[];
  /** The questions a rule may ask a seat, by the index its lines name; absent for none. */
  readonly questions?: readonly MissionQuestion[];
};

/** A counter the player picks the start of before the game: its id in the script document, its place
 *  among the script's counters and the values offered. */
export interface LoweredMapOption {
  readonly counter: string;
  readonly index: number;
  readonly values: readonly number[];
}
