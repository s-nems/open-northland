import { hexDistanceBetween, type PersonIdentity, type SubMapId } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  CounterRef,
  computerReferences,
  isPointOrArea,
  type LineField,
  type LineValue,
  listedForMultiplayer,
  movedPlaces,
  type Place,
  type Rule,
  type RuleId,
  type ScriptDocument,
  storedIn,
  type Unit,
  untaggedKind,
} from '@open-northland/map-format';
import type { MapModel, MapScopeModel } from '../../model/index.js';
import { identityOf } from '../../objects/played.js';
import { NO_GROUP } from '../../rules/catalogue.js';
import { isSharedCounter, listedCounters } from '../../rules/script/counters.js';
import { readEnding } from '../../rules/script/ending.js';
import { firstNode } from '../../rules/script/places.js';
import { forEachTypedLine, referentsIn } from '../../rules/script/references.js';
import { repeatTimes } from '../../rules/script/repeat.js';
import { seatsHeld } from '../../rules/script/seats.js';
import { outOfPlay, type ScriptIndex } from '../../rules/script/used-by.js';
import type { Check, Finding } from '../checker.js';
import { finding, MAP_SUBJECT, scopeSubject, scopesOf } from './finding.js';

/** The actions that write to a group: remove, kill, hand over, send, move, rebuild, regroup, equip,
 *  re-arm or stock it, or set its behaviour, body, fight experience or look. On the untagged of a kind
 *  they act on nearly every unit of it, of every player. A line that only reads, spares or acts on its
 *  first unit is no trap. */
const TAKING_ACTIONS: ReadonlySet<string> = new Set<ActionLine['kind']>([
  'removeGroup',
  'removeVehiclesCapped',
  'transferGroup',
  'sendGroup',
  'sendAnimals',
  'setAnimalsHoldPlace',
  'dockVehicles',
  'teleportPeople',
  'embarkPeople',
  'disembarkPeople',
  'setBuildingLevel',
  'setPeopleBehavior',
  'equipPeople',
  'replacePeopleWeapon',
  'setPeopleMaxHitpoints',
  'setPeopleScale',
  'setPeopleFrostBlows',
  'setPeopleFightExperience',
  'turnPeopleIntoAnimals',
  'turnAnimalsIntoPeople',
  'applyEffectToPeople',
  'damagePeople',
  'killPeople',
  'dressPeople',
  'healPeople',
  'addGoodsToGroup',
  'regroupVehicles',
  'setBuildingBehavior',
  'setBuildingOverlay',
  'repairBuildings',
  'setBuildingHitpoints',
  'setVehicleHitpoints',
]);
/** The actions that leave for another map, which a network game refuses to start a map with. */
const TRAVELS: ReadonlySet<string> = new Set<ActionLine['kind']>(['travelToMap', 'returnToMainMap']);
/** The condition that holds while nothing of a group is left, a group nothing filled included. */
const NOTHING_LEFT = 'groupGone';
/** The fields through which a line puts what it makes, counts or renumbers into a group. */
const GROUP_GIVEN: ReadonlySet<LineValue> = new Set([
  'newPeople',
  'newPeopleOrKeep',
  'newVehicles',
  'newVehiclesOrKeep',
  'newBuildings',
  'newBuildingsOrKeep',
  'newAnimals',
]);
const WINS = 'winMatch';
/** The action that adds a price to a tribute. */
const PRICES = 'addTributeGoods';

const rulesOf = (script: ScriptDocument): readonly Rule[] => script.folders.flatMap((folder) => folder.rules);
const ruleSubject = (subMap: SubMapId | null, rule: Rule) =>
  scopeSubject(subMap, { kind: 'id', id: rule.id });

/**
 * The traps in the rules the game plays, of the main map and of each sub-map: a
 * rule off at the start that nothing brings into play, one waiting for any of no conditions, a
 * repeating rule whose last time paces nothing, an action taking the units never given a group, a
 * wait for a group to be gone that nothing fills, a tribute opened without a price after it, in its rule
 * or another, which counts as paid at once, a signal for a seat whose computer plan does not wait for
 * it, which the game drops, a count that takes what it counts out of the groups the seat's placed
 * units of that kind are in, a rule waiting for itself to hold, which never fires, a run of a rule's
 * actions that leads back to its own rule, where the runs stop, a move out of an
 * area to a point within its range, which moves nobody, a condition on a counter no rule sets or
 * changes and no option starts, a shared counter no sub-map names, and on a map listed for multiplayer a journey
 * to another map. A rule „Pomiń w grze” plays as nothing and is no trap.
 */
export function ruleTraps(indexOf: (scope: MapScopeModel) => ScriptIndex): Check<MapModel> {
  return {
    ids: [
      'rules.neverSwitchedOn',
      'rules.anyWithoutConditions',
      'rules.pauseUnpaced',
      'rules.untaggedGroup',
      'rules.emptyGroupDied',
      'rules.tributeWithoutGoods',
      'rules.signalUnheard',
      'rules.countUngroups',
      'rules.readsItself',
      'rules.runsInLoop',
      'rules.counterNeverChanges',
      'rules.sharedOnlyMain',
      'rules.movedWithinArea',
      'rules.travelOnMultiplayer',
    ],
    run(model) {
      const counters = counterUses(model);
      return scopesOf(model).flatMap((scope) => trapsIn(model, scope, indexOf(scope), counters));
    },
  };
}

type LineCheck =
  | 'rules.untaggedGroup'
  | 'rules.emptyGroupDied'
  | 'rules.tributeWithoutGoods'
  | 'rules.signalUnheard'
  | 'rules.countUngroups'
  | 'rules.readsItself'
  | 'rules.runsInLoop'
  | 'rules.counterNeverChanges'
  | 'rules.sharedOnlyMain'
  | 'rules.movedWithinArea'
  | 'rules.travelOnMultiplayer';

/** What {@link ruleTraps} finds in the rules of `scope`. */
function trapsIn(
  model: MapModel,
  { subMap, script }: MapScopeModel,
  index: ScriptIndex,
  counters: CounterUses,
): Finding[] {
  const told = new Set<string>();
  const filled = filledGroups(script);
  const grouped = groupedUnitKeys(script.units);
  const pricing = pricingRules(script);
  const runs = actionRuns(script);
  // Only the main map starts a network game.
  const networked = subMap === null && listedForMultiplayer(model.meta.listing.types);
  const findings: Finding[] = [];
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    const atRule = (check: Finding['check'] & `rules.${string}`) =>
      findings.push(
        finding(model, check, ruleSubject(subMap, rule), { key: check }, { kind: 'rule', rule: rule.id }),
      );
    if (outOfPlay(index, rule)) atRule('rules.neverSwitchedOn');
    if (rule.require === 'any' && rule.conditions.length === 0) atRule('rules.anyWithoutConditions');
    if (rule.require !== 'all' && repeatTimes(rule).pause !== undefined) atRule('rules.pauseUnpaced');
    forEachTypedLine(rule, ({ list, index: at, line, fields }) => {
      const atLine = (check: LineCheck) =>
        findings.push(
          finding(
            model,
            check,
            ruleSubject(subMap, rule),
            { key: check },
            { kind: 'rule', rule: rule.id, line: { list, index: at } },
          ),
        );
      const taking = list === 'actions' && TAKING_ACTIONS.has(line.kind);
      if (taking && fields.some((field) => untaggedKind(storedIn(line, field)) !== undefined))
        atLine('rules.untaggedGroup');
      // The untagged of a kind holds every unit never given a group, which no line has to fill.
      const gone = line.kind === NOTHING_LEFT ? line.group : null;
      if (gone !== null && untaggedKind(gone) === undefined && !filled.has(gone))
        atLine('rules.emptyGroupDied');
      if (line.kind === 'openTribute' && line.tribute !== null && !priced(rule, at, line.tribute, pricing))
        atLine('rules.tributeWithoutGoods');
      if (line.kind === 'setSignal' && !heard(script, line.seat, line.signal)) atLine('rules.signalUnheard');
      if (takesFromGroups(rule, line, grouped)) atLine('rules.countUngroups');
      if (line.kind === 'ruleHolds' && line.rule === rule.id && undecidedBySelf(rule))
        atLine('rules.readsItself');
      if (line.kind === 'runRuleActions' && line.rule !== null && leadsTo(runs, line.rule, rule.id))
        atLine('rules.runsInLoop');
      if (
        line.kind === 'counterIs' &&
        line.counter !== null &&
        !counters.written.has(keyOf(subMap, line.counter))
      )
        atLine('rules.counterNeverChanges');
      // Said once, at the first line that names the counter.
      for (const counter of countersOf(line, fields)) {
        if (subMap !== null || !isSharedCounter(counter) || told.has(counter)) continue;
        told.add(counter);
        if (model.subMaps.size > 0 && !counters.inSubMaps.has(counter)) atLine('rules.sharedOnlyMain');
      }
      if (line.kind === 'teleportSeatFromArea' && endsWithin(script, line.area, line.destination))
        atLine('rules.movedWithinArea');
      if (networked && list === 'actions' && TRAVELS.has(line.kind)) atLine('rules.travelOnMultiplayer');
    });
  }
  return findings;
}

/** Per rule the game plays, the rules whose actions its `runRuleActions` lines run. */
function actionRuns(script: ScriptDocument): ReadonlyMap<RuleId, readonly RuleId[]> {
  const runs = new Map<RuleId, RuleId[]>();
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    const named = rule.actions.flatMap((line) =>
      line.kind === 'runRuleActions' && line.rule !== null ? [line.rule] : [],
    );
    if (named.length > 0) runs.set(rule.id, named);
  }
  return runs;
}

/** Whether running rule `from`'s actions reaches rule `to`'s, through the rules they run. */
function leadsTo(runs: ReadonlyMap<RuleId, readonly RuleId[]>, from: RuleId, to: RuleId): boolean {
  const seen = new Set<RuleId>();
  const open = [from];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    if (next === to) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    open.push(...(runs.get(next) ?? []));
  }
  return false;
}

/** Whether a rule that reads itself can never fire: the game cannot judge that condition, which leaves
 *  the rule undecided where it needs every condition, none, or has no other. */
const undecidedBySelf = (rule: Rule): boolean =>
  rule.require === 'all' || rule.require === 'none' || rule.conditions.length === 1;

/** The counters rules the game plays name, over every map: those an action sets or changes, each by
 *  {@link keyOf}, and the shared ones a sub-map's rules or computer plans name. */
interface CounterUses {
  readonly written: ReadonlySet<string>;
  readonly inSubMaps: ReadonlySet<string>;
}

/** Counter `id` as a rule of the map `subMap` names it, apart from another map's own of the same id. */
const keyOf = (subMap: SubMapId | null, id: CounterRef): string =>
  isSharedCounter(id) ? id : `${subMap ?? ''}/${id}`;

/** The counters `line` names in `fields`, those a number of it reads from among them. */
const countersOf = (line: ConditionLine | ActionLine, fields: readonly LineField[]): readonly CounterRef[] =>
  fields.flatMap((field) =>
    referentsIn(field, storedIn(line, field)).filter(
      (named): named is CounterRef => CounterRef.safeParse(named).success,
    ),
  );

function counterUses(model: MapModel): CounterUses {
  // The player's choice before the game changes a counter too.
  const written = new Set<string>(
    listedCounters(model.main.script).flatMap(({ id, option }) =>
      option === undefined ? [] : [keyOf(null, id)],
    ),
  );
  const inSubMaps = new Set<string>();
  for (const { subMap, script } of scopesOf(model)) {
    if (subMap !== null)
      for (const { names, value } of script.computer.flatMap(computerReferences))
        if (names === 'counter' && value !== null) inSubMaps.add(value);
    for (const rule of rulesOf(script)) {
      if (rule.skip === true) continue;
      if (subMap !== null && rule.objectiveCounter !== undefined) inSubMaps.add(rule.objectiveCounter);
      forEachTypedLine(rule, ({ line, fields }) => {
        const writes = line.kind === 'setCounter' || line.kind === 'addToCounter';
        if (writes && line.counter !== null) written.add(keyOf(subMap, line.counter));
        if (subMap !== null) for (const counter of countersOf(line, fields)) inSubMaps.add(counter);
      });
    }
  }
  return { written, inSubMaps };
}

/** Whether `place` moves, so its own node does not say where it stands. */
const moves = (script: ScriptDocument, place: Place): boolean =>
  (isPointOrArea(place) && place.follows !== undefined) || movedPlaces(script).has(place.id);

/** Whether point `to` lies within the range of area `from`, where the game moves nobody out of it. */
function endsWithin(script: ScriptDocument, from: string | null, to: string | null): boolean {
  const area = script.places.find((place) => place.id === from);
  const point = script.places.find((place) => place.id === to);
  if (area?.kind !== 'area' || point?.kind !== 'point' || moves(script, area) || moves(script, point))
    return false;
  return hexDistanceBetween(area.hx, area.hy, point.hx, point.hy) <= area.range;
}

/** The groups a placed unit is in or a line of a rule the game plays fills. */
function filledGroups(script: ScriptDocument): ReadonlySet<string> {
  const filled = new Set<string>();
  for (const unit of script.units) if ('group' in unit && unit.group !== undefined) filled.add(unit.group);
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    forEachTypedLine(rule, ({ line, fields }) => {
      for (const field of fields) {
        const group = GROUP_GIVEN.has(field.value) ? storedIn(line, field) : null;
        if (typeof group === 'string') filled.add(group);
      }
    });
  }
  return filled;
}

/** The rules the game plays that set a price of each tribute. */
function pricingRules(script: ScriptDocument): ReadonlyMap<string, ReadonlySet<RuleId>> {
  const pricing = new Map<string, Set<RuleId>>();
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    for (const line of rule.actions) {
      if (line.kind !== PRICES || line.tribute === null) continue;
      const rules = pricing.get(line.tribute) ?? new Set<RuleId>();
      pricing.set(line.tribute, rules.add(rule.id));
    }
  }
  return pricing;
}

/**
 * Whether `tribute`, which action `at` of `rule` opens, gets a price: from a later action of `rule`, or
 * from another rule the game plays, which may run later. The game opens a tribute paid and clears its
 * prices; only a price added after makes it owed.
 */
function priced(
  rule: Rule,
  at: number,
  tribute: string,
  pricing: ReadonlyMap<string, ReadonlySet<RuleId>>,
): boolean {
  const others = [...(pricing.get(tribute) ?? [])].some((id) => id !== rule.id);
  return (
    others || rule.actions.slice(at + 1).some((line) => line.kind === PRICES && line.tribute === tribute)
  );
}

/** Whether the computer plan of `seat` waits for `signal`, which the game requires before it takes the
 *  signal; an unfilled seat or signal is the format's empty field, not this trap. */
function heard(script: ScriptDocument, seat: number | string | null, signal: string | null): boolean {
  // A rule for each seat raises its signal for each of its seats, which is not checked here.
  if (typeof seat !== 'number' || signal === null) return true;
  const plan = script.computer.find((each) => each.seat === seat);
  return plan?.conditions.some((row) => row.kind === 'signalRaised' && row.signal === signal) === true;
}

/** The kinds of placed unit a count names, by its seat and its type. */
type CountedKind = 'person' | 'vehicle' | 'building';
const countedKey = (kind: CountedKind, seat: number | string | null, type: string | null) =>
  `${kind}|${seat}|${type}`;

/** The type a count of people names a person of `identity` by: who he is, a soldier's weapon
 *  included, since a count without a weapon counts the unarmed soldier alone. */
const identityType = ({ profession, hero, stage, sex, weapon }: PersonIdentity): string =>
  JSON.stringify([profession, hero ?? null, stage ?? null, sex ?? null, weapon ?? null]);

/** The key a count names `unit` by: its kind, seat and identity, vehicle type or house type; undefined
 *  for a unit no count names, or a man of no people. */
function countedKeyOf(unit: Unit): string | undefined {
  switch (unit.kind) {
    case 'person': {
      const identity = identityOf(unit);
      return identity === undefined ? undefined : countedKey(unit.kind, unit.seat, identityType(identity));
    }
    case 'vehicle':
      return countedKey(unit.kind, unit.seat, unit.vehicleType);
    case 'building':
      return countedKey(unit.kind, unit.seat, unit.houseType);
    default:
      return undefined;
  }
}

/** The key of each kind, seat and type a placed unit in a group is of. */
function groupedUnitKeys(units: readonly Unit[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const unit of units) {
    const key = 'group' in unit && unit.group !== undefined ? countedKeyOf(unit) : undefined;
    if (key !== undefined) keys.add(key);
  }
  return keys;
}

/** Whether `line` of `rule` counts and takes out of every group what a placed unit of its seat in a
 *  group is, the units' keys `grouped` ({@link groupedUnitKeys}). */
function takesFromGroups(
  rule: Rule,
  line: ConditionLine | ActionLine,
  grouped: ReadonlySet<string>,
): boolean {
  if (!('into' in line) || line.into !== NO_GROUP) return false;
  const placed = (kind: CountedKind, seat: number | string | null, type: string | null): boolean =>
    seatsHeld(rule, seat).some((each) => grouped.has(countedKey(kind, each, type)));
  switch (line.kind) {
    case 'personCount':
      return line.identity !== null && placed('person', line.seat, identityType(line.identity));
    case 'vehicleCount':
      return placed('vehicle', line.seat, line.vehicleType);
    case 'buildingCount':
      return placed('building', line.seat, line.houseType);
    default:
      return false;
  }
}

/**
 * Places nothing uses, and groups without a member that nothing uses, of the main map and of each
 * sub-map: no rule line, goal text or computer plan names them. A group of placed units keeps the
 * mission number the original gave them.
 */
export function unusedThings(indexOf: (scope: MapScopeModel) => ScriptIndex): Check<MapModel> {
  return {
    ids: ['rules.unusedPlace', 'rules.unusedGroup'],
    run(model) {
      return scopesOf(model).flatMap((scope) => unusedIn(model, scope, indexOf(scope)));
    },
  };
}

/** What {@link unusedThings} finds in `scope`. */
function unusedIn(model: MapModel, { subMap, script }: MapScopeModel, index: ScriptIndex): Finding[] {
  const findings: Finding[] = [];
  for (const place of script.places) {
    if (index.usesOf(place.id).length > 0) continue;
    const subject = scopeSubject(subMap, { kind: 'id', id: place.id });
    const at = { kind: 'place', place: place.id } as const;
    findings.push({
      ...finding(model, 'rules.unusedPlace', subject, { key: 'rules.unusedPlace' }, at),
      node: firstNode(place),
    });
  }
  const members = new Set(
    script.units.flatMap((unit) => ('group' in unit && unit.group !== undefined ? [unit.group] : [])),
  );
  for (const group of script.groups) {
    if (members.has(group.id) || index.usesOf(group.id).length > 0) continue;
    const subject = scopeSubject(subMap, { kind: 'id', id: group.id });
    findings.push(
      finding(
        model,
        'rules.unusedGroup',
        subject,
        { key: 'rules.unusedGroup' },
        { kind: 'group', group: group.id },
      ),
    );
  }
  return findings;
}

/** The folder the editor wrote the ending's rules into is gone from the main map's script: the choice
 *  has no rules of its own any more. */
export const endingFolderGone: Check<MapModel> = {
  ids: ['rules.endingFolderGone'],
  run(model) {
    const { folder } = model.editor.ending;
    if (folder === undefined || model.main.script.folders.some((each) => each.id === folder)) return [];
    const message = { key: 'rules.endingFolderGone' };
    return [finding(model, 'rules.endingFolderGone', MAP_SUBJECT, message, { kind: 'ending' })];
  },
};

/**
 * Whether anybody can win: a map listed for multiplayer plays by its goal
 * table, and the game adds the last one standing where nothing else decides it. A scenario is won by
 * the rule its choice wrote, or under „Własne reguły” and „Główny budynek”, which writes no win where
 * no rival has a building, by a rule the game plays that declares a win; a choice that waits for
 * players, or whose rule names players the map no longer has, is a row of its own.
 */
export const matchEnding: Check<MapModel> = {
  ids: ['rules.noWayToWin', 'rules.endingWaiting', 'rules.endingOutdated'],
  run(model) {
    const { script } = model.main;
    if (listedForMultiplayer(model.meta.listing.types)) return [];
    const reading = readEnding(model.editor, script);
    const row = (check: 'rules.noWayToWin' | 'rules.endingWaiting' | 'rules.endingOutdated') =>
      finding(model, check, MAP_SUBJECT, { key: check }, { kind: 'ending' });
    if (reading.waiting) return [row('rules.endingWaiting')];
    if (reading.written === 'outdated') return [row('rules.endingOutdated')];
    const building = reading.choice === 'mainBuilding';
    if ((reading.choice !== 'ownRules' && !building) || reading.written === 'none')
      return reading.written === 'none' ? [row('rules.noWayToWin')] : [];
    // A win on a sub-map the map travels to wins the map.
    const played = [model.main, ...model.subMaps.values()].flatMap(({ script: own }) => rulesOf(own));
    const wins = played.some(
      (rule) => rule.skip !== true && rule.actions.some((action) => action.kind === WINS),
    );
    return (building || rulesOf(script).length > 0) && !wins ? [row('rules.noWayToWin')] : [];
  },
};
