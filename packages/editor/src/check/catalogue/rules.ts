import { START_POSITIONS_SECTION } from '@open-northland/data';
import { type Rule, type ScriptDocument, type SubMapId, storedIn } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '../../model/index.js';
import { readEnding } from '../../rules/script/ending.js';
import { forEachTypedLine } from '../../rules/script/references.js';
import { repeatTimes } from '../../rules/script/repeat.js';
import { type ScriptIndex, switchedOnByOthers } from '../../rules/script/used-by.js';
import type { Check, Finding } from '../checker.js';
import { finding, MAP_SUBJECT, scopeSubject, scopesOf } from './finding.js';

/** The value a group field holds for everyone never given a group, of every player. */
const UNTAGGED = 'untagged';
/** The condition that holds while nobody of a group is alive, a group nothing filled included. */
const NOBODY_ALIVE = 'HumansDied';
/**
 * The lines whose group field puts what they place, count or select into that group rather than
 * reading it (RULES.md "Conditions that fill a group"): there „wszyscy bez grupy” means no group.
 */
const GROUP_WRITERS: ReadonlySet<string> = new Set([
  'BuildHumans',
  'BuildHouses',
  'BuildVehicles',
  'SetHuman',
  'SetHumanX',
  'SetHouse',
  'SetVehicle',
  'SetAnimal',
  'ChangeHumanObjectIdInArea',
  'ChangeMissionIdOfHumanInRange',
  'ChangeMissionIdOfPlayer',
  'ChangeMissionIdOfVehiclesInRange',
  'ChangeMissionIdOfPlayersVehiclesOnContinent',
]);
const WINS = 'MissionWon';

const rulesOf = (script: ScriptDocument): readonly Rule[] => script.folders.flatMap((folder) => folder.rules);
const ruleSubject = (subMap: SubMapId | null, rule: Rule) =>
  scopeSubject(subMap, { kind: 'id', id: rule.id });

/**
 * The traps of RULES.md section 3 in the rules the game plays, of the main map and of each sub-map: a
 * rule off at the start that no other rule switches on, one waiting for any of no conditions, a
 * repeating rule whose last time paces nothing, a line acting on everyone without a group, and a wait
 * for nobody of a group alive where nothing fills the group. A rule „Pomiń w grze” plays as nothing and
 * is no trap.
 */
export function ruleTraps(indexOf: (scope: MapScopeModel) => ScriptIndex): Check<MapModel> {
  return {
    ids: [
      'rules.neverSwitchedOn',
      'rules.anyWithoutConditions',
      'rules.pauseUnpaced',
      'rules.untaggedGroup',
      'rules.emptyGroupDied',
    ],
    run(model) {
      return scopesOf(model).flatMap((scope) => trapsIn(model, scope, indexOf(scope)));
    },
  };
}

/** What {@link ruleTraps} finds in the rules of `scope`. */
function trapsIn(model: MapModel, { subMap, script }: MapScopeModel, index: ScriptIndex): Finding[] {
  const filled = filledGroups(script);
  const findings: Finding[] = [];
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    const atRule = (check: Finding['check'] & `rules.${string}`) =>
      findings.push(
        finding(model, check, ruleSubject(subMap, rule), { key: check }, { kind: 'rule', rule: rule.id }),
      );
    if (!rule.active && !switchedOnByOthers(index, rule.id)) atRule('rules.neverSwitchedOn');
    if (rule.require === 'any' && rule.conditions.length === 0) atRule('rules.anyWithoutConditions');
    if (rule.require !== 'all' && repeatTimes(rule).pause !== undefined) atRule('rules.pauseUnpaced');
    forEachTypedLine(rule, ({ list, index: at, line, fields }) => {
      const atLine = (check: 'rules.untaggedGroup' | 'rules.emptyGroupDied') =>
        findings.push(
          finding(
            model,
            check,
            ruleSubject(subMap, rule),
            { key: check },
            { kind: 'rule', rule: rule.id, line: { list, index: at } },
          ),
        );
      const reads = !GROUP_WRITERS.has(line.op);
      if (reads && fields.some((field) => storedIn(line, field.name) === UNTAGGED))
        atLine('rules.untaggedGroup');
      if (line.op === NOBODY_ALIVE && typeof line.people === 'string' && !filled.has(line.people))
        atLine('rules.emptyGroupDied');
    });
  }
  return findings;
}

/** The groups of people a placed person is in or a line of a rule the game plays fills. */
function filledGroups(script: ScriptDocument): ReadonlySet<string> {
  const filled = new Set<string>();
  for (const unit of script.units)
    if (unit.kind === 'person' && unit.group !== undefined) filled.add(unit.group);
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    forEachTypedLine(rule, ({ line }) => {
      if (!GROUP_WRITERS.has(line.op)) return;
      const people = storedIn(line, 'people');
      if (typeof people === 'string') filled.add(people);
    });
  }
  return filled;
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
      node: { hx: place.hx, hy: place.hy },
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

/**
 * Whether anybody can win (RULES.md "How the match ends"): a map with a lobby table plays by its goal
 * table, and the game adds the last one standing where nothing else decides it. A scenario is won by
 * the rule its choice wrote, or under „Własne reguły” by a rule the game plays that declares a win;
 * a choice that waits for players, or whose rule names players the map no longer has, is a row of
 * its own.
 */
export const matchEnding: Check<MapModel> = {
  ids: ['rules.noWayToWin', 'rules.endingWaiting', 'rules.endingOutdated'],
  run(model) {
    const { script } = model.main;
    if (script.lobby !== undefined) return [];
    const reading = readEnding(model.meta, script);
    const row = (check: 'rules.noWayToWin' | 'rules.endingWaiting' | 'rules.endingOutdated') =>
      finding(model, check, MAP_SUBJECT, { key: check }, { kind: 'ending' });
    if (reading.waiting) return [row('rules.endingWaiting')];
    if (reading.written === 'outdated') return [row('rules.endingOutdated')];
    if (reading.choice !== 'ownRules') return reading.written === 'none' ? [row('rules.noWayToWin')] : [];
    // A win on a sub-map the map travels to wins the map.
    const played = [model.main, ...model.subMaps.values()].flatMap(({ script: own }) => rulesOf(own));
    const wins = played.some(
      (rule) => rule.skip !== true && rule.actions.some((action) => action.op === WINS),
    );
    return rulesOf(script).length > 0 && !wins ? [row('rules.noWayToWin')] : [];
  },
};

/**
 * What the import of an original map kept as written in the main map and each sub-map, one row per
 * kind: rows of a rule, of the script, of the lobby and of a computer plan, which the editor neither
 * shows nor changes. The original's start positions are kept too, and nothing reads them.
 */
export const keptRows: Check<MapModel> = {
  ids: ['rules.keptRows', 'players.keptRows'],
  run: (model) => scopesOf(model).flatMap((scope) => keptIn(model, scope)),
};

/** What {@link keptRows} finds in `scope`. */
function keptIn(model: MapModel, { subMap, script }: MapScopeModel): Finding[] {
  const whole = scopeSubject(subMap, { kind: 'map' });
  const findings: Finding[] = [];
  for (const rule of rulesOf(script)) {
    if ((rule.unparsed?.length ?? 0) === 0) continue;
    const message = { key: 'rules.keptRuleRows' };
    findings.push(
      finding(model, 'rules.keptRows', ruleSubject(subMap, rule), message, { kind: 'rule', rule: rule.id }),
    );
  }
  const mapRows = script.unparsed.filter((row) => row.section !== START_POSITIONS_SECTION).length;
  if (mapRows > 0) {
    const message = { key: 'rules.keptMapRows', params: { count: mapRows } };
    findings.push(finding(model, 'rules.keptRows', whole, message, null));
  }
  const lobby = script.lobby?.unparsed.length ?? 0;
  if (lobby > 0) {
    const message = { key: 'players.keptLobbyRows', params: { count: lobby } };
    findings.push(finding(model, 'players.keptRows', whole, message, { kind: 'players' }));
  }
  for (const plan of script.computer) {
    if (plan.unparsed.length === 0) continue;
    const subject = scopeSubject(subMap, { kind: 'seat', seat: plan.seat });
    const message = {
      key: 'players.keptPlanRows',
      params: { count: plan.unparsed.length, seat: plan.seat },
    };
    findings.push(finding(model, 'players.keptRows', subject, message, { kind: 'seat', seat: plan.seat }));
  }
  return findings;
}
