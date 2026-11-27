import { type Rule, type ScriptDocument, storedIn } from '@open-northland/data/map-format';
import type { MapModel } from '../../model/index.js';
import { readEnding } from '../../rules/script/ending.js';
import { forEachTypedLine } from '../../rules/script/references.js';
import { repeatTimes } from '../../rules/script/repeat.js';
import { type ScriptIndex, switchedOnByOthers } from '../../rules/script/used-by.js';
import type { Check, Finding } from '../checker.js';
import { finding, MAP_SUBJECT, mainSubject } from './finding.js';

/** The value a group field holds for everyone never given a group, of every player. */
const UNTAGGED = 'untagged';
/** The condition that holds while nobody of a group is alive, a group nothing filled included. */
const NOBODY_ALIVE = 'HumansDied';
/** The lines that put people into the group their field names: a condition that counts and gathers
 *  them, and the actions that place people or give them a group. */
const FILLS_PEOPLE: ReadonlySet<string> = new Set(['BuildHumans', 'SetHuman', 'ChangeHumanObjectIdInArea']);
const WINS = 'MissionWon';

const rulesOf = (script: ScriptDocument): readonly Rule[] => script.folders.flatMap((folder) => folder.rules);
const ruleSubject = (rule: Rule) => mainSubject({ kind: 'id', id: rule.id });

/**
 * The traps of RULES.md section 3 in the rules the game plays: a rule off at the start that no other
 * rule switches on, one waiting for any of no conditions, a repeating rule whose last time paces
 * nothing, a line acting on everyone without a group, and a wait for nobody of a group alive where
 * nothing fills the group. A rule „Pomiń w grze” plays as nothing and is no trap.
 */
export function ruleTraps(index: ScriptIndex): Check<MapModel> {
  return {
    ids: [
      'rules.neverSwitchedOn',
      'rules.anyWithoutConditions',
      'rules.pauseUnpaced',
      'rules.untaggedGroup',
      'rules.emptyGroupDied',
    ],
    run(model) {
      const { script } = model.main;
      const filled = filledGroups(script);
      const findings: Finding[] = [];
      for (const rule of rulesOf(script)) {
        if (rule.skip === true) continue;
        const atRule = (check: Finding['check'] & `rules.${string}`) =>
          findings.push(
            finding(model, check, ruleSubject(rule), { key: check }, { kind: 'rule', rule: rule.id }),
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
                ruleSubject(rule),
                { key: check },
                { kind: 'rule', rule: rule.id, line: { list, index: at } },
              ),
            );
          if (fields.some((field) => storedIn(line, field.name) === UNTAGGED)) atLine('rules.untaggedGroup');
          if (line.op === NOBODY_ALIVE && typeof line.people === 'string' && !filled.has(line.people))
            atLine('rules.emptyGroupDied');
        });
      }
      return findings;
    },
  };
}

/** The groups of people a placed unit is in or a line of a rule the game plays fills. */
function filledGroups(script: ScriptDocument): ReadonlySet<string> {
  const filled = new Set<string>();
  for (const unit of script.units)
    if (unit.kind === 'person' && unit.group !== undefined) filled.add(unit.group);
  for (const rule of rulesOf(script)) {
    if (rule.skip === true) continue;
    forEachTypedLine(rule, ({ line }) => {
      if (!FILLS_PEOPLE.has(line.op)) return;
      const people = storedIn(line, 'people');
      if (typeof people === 'string') filled.add(people);
    });
  }
  return filled;
}

/**
 * Places and groups nothing uses: no rule line, goal text or computer plan names them; a unit's
 * membership is no use of its group.
 */
export function unusedThings(index: ScriptIndex): Check<MapModel> {
  return {
    ids: ['rules.unusedPlace', 'rules.unusedGroup'],
    run(model) {
      const { script } = model.main;
      const findings: Finding[] = [];
      for (const place of script.places) {
        if (index.usesOf(place.id).length > 0) continue;
        const subject = mainSubject({ kind: 'id', id: place.id });
        const at = { kind: 'place', place: place.id } as const;
        findings.push({
          ...finding(model, 'rules.unusedPlace', subject, { key: 'rules.unusedPlace' }, at),
          node: { hx: place.hx, hy: place.hy },
        });
      }
      for (const group of script.groups) {
        if (index.usesOf(group.id).length > 0) continue;
        const subject = mainSubject({ kind: 'id', id: group.id });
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
    },
  };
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
    const rules = rulesOf(script);
    const wins = rules.some(
      (rule) => rule.skip !== true && rule.actions.some((action) => action.op === WINS),
    );
    return rules.length > 0 && !wins ? [row('rules.noWayToWin')] : [];
  },
};

/**
 * What the import of an original map kept as written, one row per kind: rows of a rule, of the
 * script, of the lobby and of a computer plan. The game reads them as it always did; the editor
 * neither shows nor changes them.
 */
export const keptRows: Check<MapModel> = {
  ids: ['rules.keptRows', 'players.keptRows'],
  run(model) {
    const { script } = model.main;
    const findings: Finding[] = [];
    for (const rule of rulesOf(script)) {
      if ((rule.unparsed?.length ?? 0) === 0) continue;
      const message = { key: 'rules.keptRuleRows' };
      findings.push(
        finding(model, 'rules.keptRows', ruleSubject(rule), message, { kind: 'rule', rule: rule.id }),
      );
    }
    if (script.unparsed.length > 0) {
      const message = { key: 'rules.keptMapRows', params: { count: script.unparsed.length } };
      findings.push(finding(model, 'rules.keptRows', MAP_SUBJECT, message, null));
    }
    const lobby = script.lobby?.unparsed.length ?? 0;
    if (lobby > 0) {
      const message = { key: 'players.keptLobbyRows', params: { count: lobby } };
      findings.push(finding(model, 'players.keptRows', MAP_SUBJECT, message, { kind: 'players' }));
    }
    for (const plan of script.computer) {
      if (plan.unparsed.length === 0) continue;
      const subject = mainSubject({ kind: 'seat', seat: plan.seat });
      const message = {
        key: 'players.keptPlanRows',
        params: { count: plan.unparsed.length, seat: plan.seat },
      };
      findings.push(finding(model, 'players.keptRows', subject, message, { kind: 'seat', seat: plan.seat }));
    }
    return findings;
  },
};
