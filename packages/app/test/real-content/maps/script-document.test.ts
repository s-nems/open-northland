import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type AuthoredJoinRows, contentJoins } from '@open-northland/data';
import { defaultEditorDocument } from '@open-northland/editor/model';
import {
  heldSlots,
  heldValue,
  isPlanCondition,
  type PlanCondition,
  type PlanTask,
  planPick,
  SIGNAL_FIELD,
  setConditionField,
  setSignal,
  setTaskField,
} from '@open-northland/editor/players';
import {
  actionRows,
  conditionNames,
  ownGroups,
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  readEnding,
  repeatTimes,
  type SentenceContext,
  scriptIndex,
  slotFields,
} from '@open-northland/editor/rules';
import {
  ComputerSeat,
  idNumber,
  type MetaDocument,
  type ScriptDocument,
  type TextsDocument,
} from '@open-northland/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import { beforeAll, describe, expect, it } from 'vitest';
import { mapNames } from '../../../src/editor/reading/names.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { pluralForm } from '../../../src/i18n/index.js';
import { STORED_NAMES } from '../../editor/support/rules-stage.js';
import { hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';
import {
  hasScriptLiftReports,
  scriptLiftReports,
  servedScript,
  servedTextDocuments,
} from './served-documents.js';

/**
 * Every v1 script document the content serves, over the same run's IR. The counts are those of the
 * shipped corpus: 227 maps, 7,944 rules, 49,107 lines. The terrain corpus test holds what needs a
 * map's decoded terrain: the format's stages and the save in the editor.
 */

/** The goal and result lines the corpus's sources hold, and the actions of them the import leaves out. */
const SOURCE_LINES = 49_160;
const DROPPED_ACTIONS = 72;

/** Reading and lowering every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;

interface ServedMap {
  readonly id: string;
  readonly cells: { readonly width: number; readonly height: number };
  readonly meta: MetaDocument;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
}

/** A plan in its canonical form, as a save writes it. */
const planText = (plan: ComputerSeat): string => JSON.stringify(ComputerSeat.parse(plan));

/**
 * `plan` with field `field` of row `at` written back as its slot's popover writes what it shows; a
 * signal's condition moved to a signal whose slot no condition holds and back, which a plan holding
 * every free signal's slot leaves as it is.
 */
function writtenBack(
  plan: ComputerSeat,
  row: PlanCondition | PlanTask,
  at: number,
  field: string,
  script: ScriptDocument,
): ComputerSeat | null {
  if (field === SIGNAL_FIELD && row.kind === 'signalRaised') {
    const held = heldSlots(plan);
    const free = script.signals.find((signal) => !held.has(idNumber(signal.id)));
    if (free === undefined) return plan;
    const away = setSignal(plan, at, free.id);
    const back = 'plan' in away ? setSignal(away.plan, at, row.signal) : away;
    return 'plan' in back ? back.plan : null;
  }
  const value = heldValue(row, field);
  return isPlanCondition(row)
    ? setConditionField(plan, at, field, value)
    : setTaskField(plan, at, field, value);
}

type Tally = Record<string, number>;

function bump(tally: Tally, key: string, count = 1): void {
  tally[key] = (tally[key] ?? 0) + count;
}

const rulesOf = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
const linesOf = (script: ScriptDocument) =>
  rulesOf(script).flatMap((rule) => [...rule.conditions, ...rule.actions]);

type Counts = keyof Omit<ScriptLiftReport, 'sourceUnits'>;

/** The corpus total of one part of the import's reports, by reason. */
function total(reports: ReadonlyMap<string, ScriptLiftReport>, part: Counts): Tally {
  const sum: Tally = {};
  for (const report of reports.values())
    for (const [reason, count] of Object.entries(report[part])) bump(sum, reason, count);
  return sum;
}

/** The reasons a placement of the source is left out as a unit. */
const UNIT_DROPS = ['unitNameUnresolved', 'unitOffMap', 'buildingOnTakenNode', 'unitOfNoSeat'] as const;

describe.runIf(hasRealIr() && existsSync(mapsDir()))('v1 script documents of the content maps', () => {
  let maps: readonly ServedMap[] = [];
  beforeAll(() => {
    maps = mapIds().map((id): ServedMap => {
      const { width, height } = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.terrain.json`), 'utf8'));
      return {
        id,
        cells: { width, height },
        meta: servedTextDocuments(id).meta,
        script: servedScript(id).document,
        texts: servedTextDocuments(id).texts,
      };
    });
  }, CORPUS_TIMEOUT_MS);

  it('type every line, a repeat and a line the import left out apart', () => {
    const lines = maps.flatMap((map) => linesOf(map.script));
    const repeats = maps.flatMap((map) => rulesOf(map.script)).filter((rule) => rule.repeat === true).length;
    // A repeating rule's self-activation is the rule's `repeat`, no line; 72 source actions
    // the game cannot act on are left out.
    expect(lines.length + repeats).toBe(SOURCE_LINES - DROPPED_ACTIONS);
  });

  it.runIf(hasScriptLiftReports())(
    'resolve only the source lines of five reasons, each as the import names it',
    () => {
      const reports = scriptLiftReports();
      expect([...reports.keys()]).toEqual(maps.map((map) => map.id));
      expect(total(reports, 'untypedLines')).toEqual({
        unknownOpcode: 34,
        playerNotASeat: 34,
        // Group 0 where the game reads no one: 15 job, vehicle and position checks, 18 building actions.
        untaggedNotRead: 33,
        // multiplayer_204_special_cap_the_flag adds 0 goods of `none`.
        nameUnresolved: 1,
        // Three sounds of codes the game names no sound by: 195, 254 and 5663.
        valueOutOfRange: 3,
      });
      const resolved = [...reports.values()].flatMap((report) => report.resolvedLines);
      const became = (how: string) => resolved.filter((line) => line.became === how).length;
      // An action the game does nothing for is left out; a condition stays, as the rule counts it: 12
      // `NumberOfHumansNearPos` and a `BuildHouse` always met, 5 `Population` checks of no seat and 15
      // checks of group 0 never.
      expect([became('dropped'), became('always'), became('never')]).toEqual([DROPPED_ACTIONS, 13, 20]);
      expect(
        resolved.filter((line) => line.list === 'actions').every((line) => line.became === 'dropped'),
      ).toBe(true);
    },
  );

  it.runIf(hasScriptLiftReports())('lose no row the game reads, and leave out only these', () => {
    const reports = scriptLiftReports();
    expect(total(reports, 'lost')).toEqual({});
    expect(total(reports, 'dropped')).toEqual({
      // 148 `startposition` lines, 4 `setpalette` under `[misc_humannames]`, 18 `playerhideinmenu`
      // under `[playermisc]`, 9 stray lines of the roster sections, 5 of rules, 2 lobby continuation
      // lines, 2 `tradeagreement` rows short of their numbers and the `HAI_Disable` that names no seat.
      undecodedLine: 189,
      // `[allowedthings]` rows for the retired trades 36 to 39.
      banOfNothing: 8,
      // A `diplomacy` row toward player 20.
      relationOfNoSeat: 1,
      // A `playerneverdies` of seat 5 on a map without one.
      flagOfUnlistedSeat: 1,
      // Diplomacy rows, relation locks, first-sighting pairs and seat names written again.
      repeatedRow: 148,
      nameOfUnlistedSeat: 4,
      repeatedConditionSlot: 12,
      unitNameUnresolved: 1,
      unitOffMap: 2,
      buildingOnTakenNode: 1,
      // 86 gatherers told to gather a good no record names.
      unitDetailUnresolved: 86,
      // Home attachments to workshops and storehouses (21) and work attachments to a tent or a home (8).
      linkUnfit: 29,
      // Two attachments whose role column the game reads as none.
      linkOfNoRole: 2,
    });
  });

  it.runIf(hasScriptLiftReports())('change the form of these source rows and nothing else', () => {
    expect(total(scriptLiftReports(), 'changed')).toEqual({
      // 573 self-activations as the last action, 134 as an earlier one.
      repeat: 707,
      wholeMap: 402,
      // The short `PlaySound` line of a sound past the game's last is dropped instead.
      tokenCount: 307,
      // Spawn lines and placed people the content plays as another tribe and trade: 90 spawn lines
      // and 553 people on the maps before the original games' own, 41 on those.
      legacyUnit: 684,
      surplusConditionSlots: 1,
      // No group on a line that gives one (1,903), a marker taken away (7).
      namedForm: 1910,
      // Population (23), BuildHouses and NumberOfSoldiers asked for none.
      neededOne: 25,
      // One weather density of 500.
      clampedValue: 1,
      // Three computer plan times between two whole seconds, on one map.
      roundedTime: 3,
      // One computer soldier count asking for none, stored as `always`.
      heldAtOnce: 1,
    });
  });

  it.runIf(hasScriptLiftReports())(
    'hold every placement of the source as a unit, or count it left out',
    () => {
      const reports = scriptLiftReports();
      for (const map of maps) {
        const report = reports.get(map.id);
        const dropped = UNIT_DROPS.reduce((sum, reason) => sum + (report?.dropped[reason] ?? 0), 0);
        expect(map.script.units.length + dropped, map.id).toBe(report?.sourceUnits);
      }
    },
  );

  it('store every settler as the tribe and trade the content plays it as, so joining again moves none', () => {
    const joins = contentJoins(rawIrUnderTest() as AuthoredJoinRows);
    const moved: string[] = [];
    const played = (where: string, tribe: string, job: string): void => {
      const pair = { tribe: joins.tribe(tribe) ?? -1, job: joins.job(job) ?? -1 };
      const again = joins.unit(pair.tribe, pair.job);
      if (again.tribe !== pair.tribe || again.job !== pair.job) moved.push(`${where}: ${tribe} ${job}`);
    };
    for (const { id, script } of maps) {
      for (const unit of script.units)
        if (unit.kind === 'person' && unit.noPeople !== true)
          played(`${id} ${unit.id}`, unit.tribe, unit.job);
      for (const line of linesOf(script)) {
        if (line.kind === 'spawnPeople' && line.tribe !== null && line.job !== null)
          played(`${id} ${line.kind}`, line.tribe, line.job);
      }
      for (const { seat, tasks } of script.computer) {
        for (const task of tasks)
          if (task.kind === 'spawnPeople') played(`${id} seat ${seat}`, task.tribe, task.job);
      }
    }
    expect(moved).toEqual([]);
  });

  it('open a folder at each separator rule the source divides its script with', () => {
    const opened = maps.flatMap(({ id, script }) =>
      script.folders.slice(1).map((folder) => ({ id, folder })),
    );
    expect(opened).toHaveLength(SEPARATORS);
    expect(new Set(opened.map(({ id }) => id)).size).toBe(SEPARATED_DOCUMENTS);
    // Each opens on its separator, an untitled run of hyphens without lines.
    const opening = ({ folder }: (typeof opened)[number]) => {
      const [first] = folder.rules;
      return [
        folder.label,
        first?.label?.replaceAll('-', ''),
        first?.conditions.length,
        first?.actions.length,
      ];
    };
    expect(opened.map(opening)).toEqual(opened.map(() => [undefined, '', 0, 0]));
  });

  it('pace every repeating rule by a condition its place names, or by none', () => {
    const paces: Tally = {};
    for (const rule of maps.flatMap((map) => rulesOf(map.script))) {
      if (rule.repeat !== true) continue;
      const { pause, interval } = repeatTimes(rule);
      bump(paces, pause !== undefined ? 'pause' : interval !== undefined ? 'interval' : 'unpaced');
    }
    expect(paces).toEqual(REPEAT_PACES);
  });

  it('build the used-by index, every rule found among the uses of what it names', () => {
    const missing: string[] = [];
    for (const map of maps) {
      const index = scriptIndex(map);
      for (const [run, rule] of rulesOf(map.script).entries()) {
        if (index.rule(rule.id)?.run !== run) missing.push(`${map.id} ${rule.id}: run`);
        for (const referent of index.namedBy(rule.id)) {
          const used = index.usesOf(referent).some((use) => use.where !== 'computer' && use.rule === rule.id);
          if (!used) missing.push(`${map.id} ${rule.id}: ${JSON.stringify(referent)}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('read adjacent lines of a shortcut as one action row', () => {
    const pairs: Tally = {};
    for (const { script } of maps) {
      for (const rule of rulesOf(script)) {
        for (const row of actionRows(rule.actions, ownGroups(script))) {
          if (row.count === 2 && row.shortcut !== null) bump(pairs, row.shortcut);
        }
      }
    }
    expect(pairs).toEqual(SHORTCUT_PAIRS);
  });

  it('read every computer plan as sentences and write each field a sentence shows back byte for byte', async () => {
    const words = await loadEditorMessages('pol');
    const counted = { seats: 0, conditions: 0, tasks: 0, fields: 0 };
    const changed: string[] = [];
    for (const map of maps) {
      const scope = { script: map.script, texts: map.texts, briefing: { pages: [] } as never };
      const names = mapNames(scope, () => map.meta, scriptIndex(scope), STORED_NAMES, 'pol', words);
      const context: SentenceContext = {
        vocabulary: words.rules.vocabulary,
        names,
        plural: (count, forms) => pluralForm(count, forms, 'pl'),
        checkSeconds: 1,
      };
      for (const plan of map.script.computer) {
        counted.seats += 1;
        const text = planText(plan);
        const signals = new Set<string>(map.script.signals.map((signal) => signal.id));
        const planNames: PlanNames = {
          condition: conditionNames(plan, context),
          signal: (id) => (signals.has(id) ? { number: idNumber(id) } : undefined),
          orders: (orders) => orders,
        };
        const writes = (row: PlanCondition | PlanTask, at: number, fields: readonly string[]) => {
          for (const field of fields) {
            if (planPick(row, field) === null) continue;
            counted.fields += 1;
            const back = writtenBack(plan, row, at, field, map.script);
            if (back === null || planText(back) !== text)
              changed.push(
                `${map.id} seat ${plan.seat} ${isPlanCondition(row) ? 'condition' : 'task'} ${at} ${field}`,
              );
          }
        };
        for (const [at, row] of plan.conditions.entries()) {
          counted.conditions += 1;
          writes(row, at, slotFields(planConditionSentence(row, plan.seat, context, planNames)));
        }
        for (const [at, task] of plan.tasks.entries()) {
          counted.tasks += 1;
          writes(task, at, slotFields(planTaskSentence(task, plan.seat, context, planNames)));
        }
      }
    }
    expect(changed).toEqual([]);
    expect(counted).toEqual(PLAN_ROWS);
  });

  it("read each map's ending as its documents set it", () => {
    const readings: Tally = {};
    for (const { meta, script } of maps) {
      const editor = defaultEditorDocument(meta.header.map, script);
      const { choice, written } = readEnding(editor, script);
      bump(readings, `${editor.kind} ${choice} ${written}`);
    }
    expect(readings).toEqual(ENDING_READINGS);
  });
});

/** The corpus's computer plans: seats, their conditions and tasks, and the fields their sentences show
 *  as slots, each written back. */
const PLAN_ROWS = { seats: 781, conditions: 1468, tasks: 2653, fields: 17_671 };
/** The separator rules of the corpus, each opening a folder, and the documents they stand in: the 8th
 *  Wonder campaign's maps 3-1, 3-3 with its three sub-maps, and 3-4. */
const SEPARATORS = 30;
const SEPARATED_DOCUMENTS = 6;
/** How the corpus's 707 repeating rules are paced (MAP-FORMAT.md "Interval and pause"). */
const REPEAT_PACES: Tally = { interval: 175, pause: 10, unpaced: 522 };
/** The corpus's action rows of two lines, by shortcut. */
const SHORTCUT_PAIRS: Tally = { bothWays: 194, unlockHouse: 6, unlockJob: 6 };
/** What `readEnding` reads for the corpus, by map kind, choice and what is written for it: every
 *  scenario ends by its own rules, and a skirmish by elimination unless its rules declare a player won
 *  or lost (35 maps, among them `czarnoksieznik_z_szeolu`), where the game adds no last-one-standing
 *  rule. `battle_for_the_four_hills_multiplayer` ends by elimination beside a row waiting for a win
 *  that no rule declares. The original games' resource maps (9, among them
 *  `multiplayer_001_ressourcen`) end by a goal row of several goods, which the editor reads and writes
 *  as its goods ending. */
const ENDING_READINGS: Tally = {
  'scenario ownRules current': 158,
  'skirmish eliminate current': 25,
  'skirmish goods current': 9,
  'skirmish ownRules current': 35,
};
