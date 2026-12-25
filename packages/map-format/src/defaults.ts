import { FIRST_BUILDING_STAGE } from './script/building.js';
import { BUILD_DEFAULT_COUNT, PATROL_DEFAULT_PAUSE_SECONDS } from './script/computer.js';
import { CONDITION_MODIFIERS, GOAL_FIELDS, type LineField, RESULT_FIELDS } from './script/lines.js';

/**
 * What an absent optional field of a map document means, owned by the format and frozen with its
 * version (MAP-FORMAT.md "Canonical form"): `{ value }` stands for that value, which lowering writes
 * and a reader also accepts written out; `none`, that the document holds none of it (no name, label,
 * cap, flag, entry or place), which lowering writes as the game's form of nothing;
 * `standard`, that the map leaves the matter to the game's standard rules or to the room, which only
 * a field that configures nothing at all may do; `ownPeople`, that the person, vehicle or ban is of
 * the people the roster gives its seat, which lowering writes out and no document names. A field is
 * keyed by its path: keys joined by `.`, a list's entries at the list's path, a union's member as
 * `[kind=<kind>]`.
 */
export type FormatDefault = { readonly value: unknown } | 'none' | 'standard' | 'ownPeople';

/** The civilian men a computer seat's plan breeds towards when its `civilians.target` is absent. */
export const FORMAT_AI_UNIT_LIMIT = 80;

/** `fields` of every kind of the list at `list`, each meaning none when absent: a label, a flag, an
 *  entry. */
const absent = (list: string, kinds: readonly string[], ...fields: readonly string[]) =>
  Object.fromEntries(
    kinds.flatMap((kind) => fields.map((field) => [`${list}[kind=${kind}].${field}`, 'none' as const])),
  );
/** The fields a later version added to the kinds of a list of rule lines, each standing for its
 *  default. */
const addedFields = (list: string, kinds: Readonly<Record<string, readonly LineField[]>>) =>
  Object.fromEntries(
    Object.entries(kinds).flatMap(([kind, fields]) =>
      fields.flatMap((field) =>
        'default' in field
          ? [[`${list}[kind=${kind}].${field.name}`, { value: field.default }] as const]
          : [],
      ),
    ),
  );
/** The tribe of every kind of the list at `list`, absent for the people of the seat. */
const ownPeople = (list: string, kinds: readonly string[]) =>
  Object.fromEntries(kinds.map((kind) => [`${list}[kind=${kind}].tribe`, 'ownPeople' as const]));
const UNIT_KINDS = ['building', 'person', 'monster', 'animal', 'vehicle', 'signpost'];
/** The fields of who a person is that mean none when absent: no hero, a grown person, a man. */
const IDENTITY_FIELDS = ['hero', 'stage', 'sex'];
/** An identity at `path`, where a soldier's weapon stands beside it: absent, he is unarmed. */
const identityAt = (path: string): Record<string, FormatDefault> =>
  Object.fromEntries([...IDENTITY_FIELDS, 'weapon'].map((field) => [`${path}.${field}`, 'none' as const]));
/** A figure at `path`: an identity whose absent tribe is the people of its seat. */
const figureAt = (path: string): Record<string, FormatDefault> => ({
  [`${path}.tribe`]: 'ownPeople',
  ...identityAt(path),
});
const FIGURE_ACTIONS = ['spawnPeople', 'allowProfession', 'discoverProfession'];
const IDENTITY_CONDITIONS = ['personCount', 'workerCount', 'peopleHaveProfession'];
const IDENTIFIED_CONDITIONS = [
  'always',
  'timeSinceStart',
  'randomTimeSinceStart',
  'combined',
  'delayedChange',
  'stanceIs',
  'someoneInArea',
  'buildingInArea',
  'seatMet',
  'seatDiedOut',
  'soldierCount',
  'timerCycle',
  'seatAttacked',
  'goodsAmount',
  'inhabitantCount',
  'casualtyCount',
  'counterIs',
  'forceInArea',
  'seatDefenceless',
  'enemyNearBuildings',
];
const STICKY_CONDITIONS = [
  'combined',
  'delayedChange',
  'stanceIs',
  'someoneInArea',
  'buildingInArea',
  'seatMet',
  'soldierCount',
  'goodsAmount',
  'inhabitantCount',
  'casualtyCount',
  'counterIs',
  'forceInArea',
  'seatDefenceless',
  'enemyNearBuildings',
];
/** The tasks that take a band of soldiers, each with a weight. */
const BAND_TASKS = ['defend', 'attack', 'attackSeat', 'patrol', 'landing'];
/** The tasks with no weight: those that act once or each time their condition turns on, a build, the
 *  towers' crew. */
const UNWEIGHTED_TASKS = ['spawnPeople', 'setStance', 'setParts', 'switchOnRule', 'build', 'manTowers'];

/** The script document's optional fields. */
export const SCRIPT_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'header.subMap': 'none',
  'seats.name': 'none',
  'seats.shortName': 'none',
  'seats.neverDies': 'none',
  lobby: 'none',
  'lobby.offers.noIdle': 'none',
  'lobby.hidden': 'none',
  'lobby.fixedColors': 'none',
  'victory[kind=inhabitants].soldiers': 'none',
  ...absent('places', ['point', 'area', 'square', 'route'], 'label'),
  ...absent('places', ['point', 'area'], 'follows', 'perSeat', 'seatNodes'),
  ...absent('groups', ['people', 'vehicles', 'buildings', 'animals'], 'label', 'perSeat'),
  'groups[kind=people].name': 'none',
  'groups[kind=people].palettes': 'none',
  'groups[kind=buildings].trades': 'none',
  'signals.label': 'none',
  'tributes.label': 'none',
  'tributes.perSeat': 'none',
  counters: 'none',
  'counters.label': 'none',
  'counters.values': 'none',
  'counters.option': 'none',
  'counters.perSeat': 'none',
  sharedCounters: 'none',
  'sharedCounters.label': 'none',
  'sharedCounters.values': 'none',
  'sharedCounters.option': 'none',
  buttons: 'none',
  'buttons.label': 'none',
  'buttons.hint': 'none',
  'buttons.pinned': 'none',
  'buttons.once': 'none',
  'buttons.shownAtStart': 'none',
  'buttons.cost': 'none',
  questions: 'none',
  'questions.label': 'none',
  'questions.text': 'none',
  'questions.picture': 'none',
  'questions.answers.icon': 'none',
  'questions.computerAnswer': 'none',
  'buttons.cooldownSeconds': 'none',
  'folders.label': 'none',
  'folders.rules.label': 'none',
  'folders.rules.seats': 'none',
  'folders.rules.active': 'none',
  'folders.rules.visible': 'none',
  'folders.rules.objective': 'none',
  'folders.rules.objectiveCounter': 'none',
  'folders.rules.objectiveCountdown': 'none',
  'folders.rules.objectiveSeat': 'none',
  ...absent('folders.rules.conditions', Object.keys(GOAL_FIELDS), ...Object.keys(CONDITION_MODIFIERS)),
  ...addedFields('folders.rules.conditions', GOAL_FIELDS),
  ...addedFields('folders.rules.actions', RESULT_FIELDS),
  'folders.rules.repeat': 'none',
  'folders.rules.skip': 'none',
  ...Object.assign(
    {},
    ...FIGURE_ACTIONS.map((kind) => figureAt(`folders.rules.actions[kind=${kind}].figure`)),
  ),
  'folders.rules.actions[kind=spawnVehicle].tribe': 'ownPeople',
  ...figureAt('folders.rules.conditions[kind=professionDiscovered].figure'),
  ...Object.assign(
    {},
    ...IDENTITY_CONDITIONS.map((kind) => identityAt(`folders.rules.conditions[kind=${kind}].identity`)),
  ),
  'folders.rules.actions[kind=spawnBuilding].variant': 'none',
  'folders.rules.actions[kind=spawnBuilding].stage': { value: FIRST_BUILDING_STAGE },
  'computer.disabled': 'none',
  'computer.planOnly': 'none',
  'computer.switchedOff': 'none',
  'computer.civilians': { value: { target: FORMAT_AI_UNIT_LIMIT } },
  'computer.civilians.target': { value: FORMAT_AI_UNIT_LIMIT },
  'computer.civilians.cap': 'none',
  'computer.idleArea': 'standard',
  ...absent('computer.conditions', [...IDENTIFIED_CONDITIONS, 'signalRaised'], 'label'),
  ...absent('computer.conditions', STICKY_CONDITIONS, 'sticky'),
  'computer.conditions[kind=delayedChange].onDeactivation': 'none',
  ...absent('computer.conditions', ['someoneInArea', 'buildingInArea'], 'enemiesOnly'),
  ...absent('computer.conditions', ['someoneInArea', 'enemyNearBuildings'], 'soldiersOnly'),
  'computer.conditions[kind=buildingInArea].finishedOnly': 'none',
  'computer.conditions[kind=buildingInArea].houseType': 'none',
  'computer.conditions[kind=signalRaised].raisedAtStart': 'none',
  ...absent('computer.tasks', [...BAND_TASKS, ...UNWEIGHTED_TASKS, 'disband'], 'label'),
  ...absent('computer.tasks', [...BAND_TASKS, ...UNWEIGHTED_TASKS], 'inactive'),
  ...absent('computer.tasks', BAND_TASKS, 'soldiers.max'),
  ...figureAt('computer.tasks[kind=spawnPeople].figure'),
  'computer.tasks[kind=spawnPeople].once': 'none',
  'computer.tasks[kind=patrol].pauseSeconds': { value: PATROL_DEFAULT_PAUSE_SECONDS },
  'computer.tasks[kind=build].count': { value: BUILD_DEFAULT_COUNT },
  'computer.tasks[kind=landing].vehicleType': 'none',
  'computer.tasks[kind=manTowers].archers': 'none',
  ...ownPeople('start.bans', ['profession', 'houseType', 'good']),
  ...absent('start.bans', ['profession'], ...IDENTITY_FIELDS),
  ...absent('start.papers', ['learnPermit'], ...IDENTITY_FIELDS),
  ...absent('units', UNIT_KINDS, 'label'),
  ...absent('units', ['building', 'person', 'monster', 'animal', 'vehicle'], 'group'),
  ...absent('units', ['building', 'vehicle'], 'stock'),
  'units[kind=building].variant': 'none',
  'units[kind=building].stage': { value: FIRST_BUILDING_STAGE },
  'units[kind=building].conditionPct': 'none',
  'units[kind=building].hitpoints': 'standard',
  'units[kind=building].noUpgrade': 'none',
  'units[kind=building].noStockLimit': 'none',
  ...absent('units', ['person', 'monster', 'animal'], 'behavior'),
  ...ownPeople('units', ['person', 'vehicle']),
  ...absent('units', ['person'], ...IDENTITY_FIELDS),
  'units[kind=person].gathers': 'none',
  'units[kind=person].home': 'none',
  'units[kind=person].work': 'none',
  'units[kind=person].crews': 'none',
  'units[kind=person].crews.inside': 'none',
  'units[kind=person].experience': 'none',
  'units[kind=person].equipment': 'none',
  'units[kind=person].equipment.weapon': 'none',
  'units[kind=person].equipment.armor': 'none',
  'units[kind=person].equipment.boots': 'none',
  'units[kind=person].equipment.tool': 'none',
  'units[kind=person].equipment.misc': 'none',
  'units[kind=person].hitpoints': 'standard',
  'units[kind=person].scalePct': 'none',
  'units[kind=person].frostBlows': 'none',
  'units[kind=monster].hitpoints': 'standard',
  'units[kind=monster].scalePct': 'none',
  'units[kind=monster].frostBlows': 'none',
  'units[kind=animal].holdsPlace': 'none',
};

/** The meta document's optional fields. */
export const META_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'identity.created': 'none',
  'identity.saved': 'none',
  'identity.version': 'none',
  'identity.version.description': 'none',
  description: 'none',
  author: 'none',
  checkedAgainst: 'none',
  'origin[kind=original].folder': 'none',
  'origin[kind=original].game': 'none',
  'origin[kind=original].copyOf': 'none',
  'origin[kind=original].copyOf.revision': 'none',
  'origin[kind=editor|generator].copyOf': 'none',
  'origin[kind=editor|generator].copyOf.revision': 'none',
  'listing.multiplayerOnly': 'none',
  'listing.music': 'standard',
  'listing.campaignMission': 'none',
  'listing.mode': 'none',
  'listing.mode.of': 'none',
  'listing.mode.description': 'none',
  'listing.roomDefaults': 'standard',
  'listing.roomDefaults.oreYield': 'standard',
  picture: 'none',
  items: 'none',
  'items.ground': 'none',
  'items.values': 'none',
  'items.values.uses': 'none',
  'items.values.workFactorPct': 'none',
  'items.values.restorePct': 'none',
  'items.values.restorePct.hunger': 'none',
  'items.values.restorePct.fatigue': 'none',
  'items.values.restorePct.healthMax': 'none',
  'items.values.stopsToDrink': 'none',
  'items.values.damageDealtPct': 'none',
  'items.values.criticalHit': 'none',
  'items.values.damageTakenPct': 'none',
  'items.values.walkStepTicksSaved': 'none',
  'items.values.frostOnHitPct': 'none',
  'items.values.weaponDamage': 'none',
  'items.values.weaponWeight': 'none',
  'items.values.armorBlockingValue': 'none',
  'items.values.armorWeight': 'none',
  peoples: 'none',
  balance: 'none',
  'balance.personHitpoints': 'none',
  'balance.weapons': 'none',
  'balance.weapons.damage': 'none',
  'balance.buildings': 'none',
  'balance.buildings.hitpoints': 'none',
  'balance.buildings.construction': 'none',
  'peoples.buildings.looks.tribe': 'none',
  'peoples.buildings.looks.custom': 'none',
  'peoples.icon': 'none',
  'peoples.settlerArt.tribe': 'none',
  'peoples.settlerArt.graphics': 'none',
  'peoples.settlerArt.slots': 'none',
  'peoples.settlerArt.slots.tribe': 'none',
  'peoples.settlerArt.slots.graphics': 'none',
  'subMaps.description': 'none',
  'subMaps.music': 'standard',
  'assets[type=image/png].label': 'none',
  'assets[type=image/webp].label': 'none',
  'assets[type=audio/ogg].label': 'none',
  'assets[type=video/webm].subtitles': 'none',
  'assets[type=video/webm].label': 'none',
  'assets[type=text/vtt].label': 'none',
  'assets[type=application/x-bmd].label': 'none',
};

/** The terrain document's optional fields. An absent `tints` lane tints no cell, absent object tints
 *  no object, and absent road kinds leave every road the game's own stone road. */
export const TERRAIN_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'header.subMap': 'none',
  'objects.infinite': 'none',
  'objects.tints': 'none',
  'roads.kinds': 'none',
  tints: 'none',
};

/** The texts document's optional fields. */
export const TEXTS_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'header.subMap': 'none',
};

/** The briefing document's optional fields. An absent `align` sets a line flush left and an absent
 *  `color` in its style's own colour, as the book draws a block that names neither. */
export const BRIEFING_DEFAULTS: Readonly<Record<string, FormatDefault>> = {
  'header.subMap': 'none',
  'pages.layout[kind=title|body].align': 'none',
  'pages.layout[kind=title|body].color': 'none',
  'pages.converted.*[kind=paragraph].align': 'none',
  'pages.converted.*[kind=paragraph].color': 'none',
  'pages.converted.*[kind=voice].asset': 'none',
  'pages.converted.*[kind=views].align': 'none',
};
