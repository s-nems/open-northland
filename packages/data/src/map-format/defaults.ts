/**
 * What an absent optional field of a map document means, owned by the format and frozen with its
 * version (MAP-FORMAT.md "Canonical form"): `{ value }` stands for that value, which lowering writes
 * and a reader also accepts written out; `none`, that the document holds none of it (no name, label,
 * cap, flag, entry, place or module part), which lowering writes as the game's form of nothing;
 * `standard`, that the map leaves the matter to the game's standard rules or to the room, which only
 * a field that configures nothing at all may do. A field is keyed by its path: keys joined by `.`, a
 * list's entries at the list's path, a union's member as `[kind=<kind>]`.
 */
export type FormatDefault = { readonly value: unknown } | 'none' | 'standard';

/** The civilian men a computer seat's plan breeds towards when its `unitLimit` is absent. */
export const FORMAT_AI_UNIT_LIMIT = 80;

/** The values an absent module field stands for; parsing writes them out (MAP-FORMAT.md "Modules"). */
export const MODULE_DEFAULTS = {
  /** A gear grant is drawn for every soldier. */
  chancePct: 100,
  /** A gear grant gives no second good. */
  extraChancePct: 0,
  /** A landing ship shows nothing around it. */
  revealNodes: 0,
} as const;

/** An empty list a module field stands for when absent. */
const NO_ENTRIES = { value: [] } as const;

const labelled = (list: string, kinds: readonly string[]) =>
  Object.fromEntries(kinds.map((kind) => [`${list}[kind=${kind}].label`, 'none' as const]));
const CONDITION_KINDS = [
  'true',
  'onTime',
  'onConditions',
  'onConditionChangeDelayed',
  'onDiplomacyChange',
  'onCreatureInRange',
  'onHouseInRange',
  'onPlayerSeen',
  'onPlayerDead',
  'onNumberOfSoldiers',
  'onExternal',
  'onTimer',
];

/** The script document's optional fields. */
export const SCRIPT_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'header.subMap': 'none',
  'seats.name': 'none',
  'seats.shortName': 'none',
  'seats.neverDies': 'none',
  lobby: 'none',
  'lobby.unparsed.at': 'none',
  goals: 'none',
  ...labelled('places', ['point', 'area', 'square']),
  ...labelled('groups', ['people', 'vehicles', 'buildings', 'animals']),
  'groups[kind=people].name': 'none',
  'groups[kind=people].palettes': 'none',
  'groups[kind=buildings].trades': 'none',
  'signals.label': 'none',
  'tributes.label': 'none',
  'units[kind=building].group': 'none',
  'units[kind=building].stock': 'none',
  'units[kind=building].conditionPct': 'none',
  'units[kind=person].group': 'none',
  'units[kind=person].behaviour': 'none',
  'units[kind=person].gathers': 'none',
  'units[kind=person].home': 'none',
  'units[kind=person].work': 'none',
  'units[kind=person].crews': 'none',
  'units[kind=person].experience': 'none',
  'units[kind=person].equipment': 'none',
  'units[kind=person].equipment.armor': 'none',
  'units[kind=person].equipment.boots': 'none',
  'units[kind=person].equipment.tool': 'none',
  'units[kind=person].equipment.misc': 'none',
  'units[kind=person].hitpoints': 'standard',
  'units[kind=person].scalePct': 'none',
  'units[kind=animal].group': 'none',
  'units[kind=animal].behaviour': 'none',
  'units[kind=vehicle].group': 'none',
  'units[kind=vehicle].stock': 'none',
  'folders.label': 'none',
  'folders.rules.label': 'none',
  'folders.rules.goalText': 'none',
  'folders.rules.repeat': 'none',
  'folders.rules.skip': 'none',
  'folders.rules.unparsed': 'none',
  'computer.unitLimit': { value: FORMAT_AI_UNIT_LIMIT },
  'computer.maxUnitLimit': 'none',
  'computer.defaultPosition': 'standard',
  ...labelled('computer.conditions', CONDITION_KINDS),
  'computer.tasks[kind=defend].inactive': 'none',
  'computer.tasks[kind=defend].max': 'none',
  'computer.tasks[kind=attack].inactive': 'none',
  'computer.tasks[kind=attack].max': 'none',
  'computer.tasks[kind=createCreatures].inactive': 'none',
  'computer.tasks[kind=createCreatures].group': 'none',
  'computer.tasks[kind=changeDiplomacy].inactive': 'none',
  'computer.unparsed.at': 'none',
  'modules.siege': 'standard',
  'modules.siege.attacks.launches.notice': 'none',
  'modules.siege.attacks.launches.notice.detail': 'none',
  'modules.siege.attacks.targets.landings': NO_ENTRIES,
  'modules.siege.attacks.notice': 'none',
  'modules.siege.attacks.notice.detail': 'none',
  'modules.siege.landings': 'none',
  'modules.siege.landings.notice': 'none',
  'modules.siege.landings.notice.detail': 'none',
  'modules.siege.landings.revealNodes': { value: MODULE_DEFAULTS.revealNodes },
  'modules.siege.catapults': 'none',
  'modules.siege.builders': 'none',
  'modules.siege.porters': 'none',
  'modules.siege.towerGarrison': 'none',
  'modules.gearSchedule': 'standard',
  'modules.gearSchedule.steps.notice': 'none',
  'modules.gearSchedule.steps.notice.detail': 'none',
  'modules.gearSchedule.steps.grants': NO_ENTRIES,
  'modules.gearSchedule.steps.grants.chancePct': { value: MODULE_DEFAULTS.chancePct },
  'modules.gearSchedule.steps.grants.extraChancePct': { value: MODULE_DEFAULTS.extraChancePct },
  'modules.gearSchedule.steps.weaponUpgrades': NO_ENTRIES,
  'modules.deathDrops': 'standard',
  'unparsed.at': 'none',
};

/** The meta document's optional fields. */
export const META_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'identity.created': 'none',
  'identity.saved': 'none',
  description: 'none',
  author: 'none',
  'ending.folder': 'none',
  checkedAgainst: 'none',
  'origin[kind=original].folder': 'none',
  'origin[kind=original].game': 'none',
  'origin[kind=original].copyOf': 'none',
  'origin[kind=editor|generator].copyOf': 'none',
  'listing.multiplayerOnly': 'none',
  'listing.music': 'standard',
  'listing.campaign': 'none',
  'listing.mode': 'none',
  'listing.mode.of': 'none',
  'listing.mode.detail': 'none',
  'listing.roomDefaults': 'standard',
  'listing.roomDefaults.oreYield': 'standard',
  picture: 'none',
  'subMaps.description': 'none',
  'subMaps.music': 'standard',
};
