import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { type Figure, peopleIndex } from '@open-northland/data';
import { defaultEditorDocument } from '@open-northland/editor/model';
import {
  heldSlots,
  heldValue,
  isPlanCondition,
  type PlanCondition,
  type PlanPeople,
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
import { pluralForm } from '@open-northland/i18n';
import {
  ComputerSeat,
  forEachScriptFigure,
  idNumber,
  type MetaDocument,
  type ScriptDocument,
  seatTribes,
  type TextsDocument,
} from '@open-northland/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEditorMessages } from '../../../../editor-ui/src/i18n/index.js';
import { mapNames } from '../../../../editor-ui/src/reading/names.js';
import { STORED_NAMES } from '../../../../editor-ui/test/support/rules-stage.js';
import { hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';
import {
  hasScriptLiftReports,
  scriptLiftReports,
  servedScript,
  servedTextDocuments,
} from './served-documents.js';
import { convertedStems, replacedMapIds } from './source-files.js';

/**
 * Every v1 script document the content serves, over the same run's IR. The counts are those of the
 * converted corpus: 225 maps, 7,914 rules, 48,892 lines and repeats. The terrain corpus test holds what needs a
 * map's decoded terrain: the format's stages and the save in the editor.
 */

/** The goal and result lines the corpus's sources hold, and the actions of them the import leaves out. */
const SOURCE_LINES = 48_924;
const DROPPED_ACTIONS = 32;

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
  of: PlanPeople,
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
    : setTaskField(plan, at, field, value, of);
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

/** The reasons a placement of the source is left out as a unit, as one the world build skips or as one
 *  no unit holds. */
const UNIT_DROPS = [
  'unitNameUnresolved',
  'unitOffMap',
  'buildingOnTakenNode',
  'unitOfNoSeat',
  'unitOfAnimalTribe',
] as const;
const UNIT_LOSSES = ['unitNotPlayed'] as const;

/** The people the corpus's documents name: those of a tribe (units, spawn lines, lines that allow or
 *  discover, computer tasks) and those of whatever people (counting lines, bans). */
const NAMED_PEOPLE = { figures: 46_487, identities: 96 };

/** The fields a figure holds in one order, so two that name the same are one text. */
const figureText = (figure: Figure): string =>
  JSON.stringify(
    Object.entries(figure)
      .filter(([, held]) => held !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

describe.runIf(hasRealIr() && existsSync(mapsDir()))(
  'v1 script documents of the converted content maps',
  () => {
    let maps: readonly ServedMap[] = [];
    beforeAll(() => {
      // What the import made of the originals; a map the pack carries in the format was made elsewhere.
      maps = convertedStems(mapIds()).map((id): ServedMap => {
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
      const repeats = maps
        .flatMap((map) => rulesOf(map.script))
        .filter((rule) => rule.repeat === true).length;
      // A repeating rule's self-activation is the rule's `repeat`, no line; 54 source actions
      // the game cannot act on are left out.
      expect(lines.length + repeats).toBe(SOURCE_LINES - DROPPED_ACTIONS);
    });

    it.runIf(hasScriptLiftReports())(
      'resolve only the source lines of four reasons, each as the import names it',
      () => {
        const reports = scriptLiftReports();
        const replaced = replacedMapIds();
        expect([...reports.keys()].filter((id) => !replaced.has(id))).toEqual(maps.map((map) => map.id));
        expect(total(reports, 'untypedLines')).toEqual({
          unknownOpcode: 34,
          playerNotASeat: 12,
          // multiplayer_204_special_cap_the_flag adds 0 goods of `none`.
          nameUnresolved: 1,
          // Three sounds of codes the game names no sound by: 195, 254 and 5663.
          valueOutOfRange: 3,
        });
        const resolved = [...reports.values()].flatMap((report) => report.resolvedLines);
        const became = (how: string) => resolved.filter((line) => line.became === how).length;
        // An action the game does nothing for is left out; a condition stays, as the rule counts it: 12
        // `NumberOfHumansNearPos` and a `BuildHouse` always met, and 5 `Population` checks of no seat never.
        expect([became('dropped'), became('always'), became('never')]).toEqual([DROPPED_ACTIONS, 13, 5]);
        expect(
          resolved.filter((line) => line.list === 'actions').every((line) => line.became === 'dropped'),
        ).toBe(true);
      },
    );

    it.runIf(hasScriptLiftReports())('lose no row the game reads, and leave out only these', () => {
      const reports = scriptLiftReports();
      expect(total(reports, 'lost')).toEqual({});
      expect(total(reports, 'dropped')).toEqual({
        // 564 `noseenfirstmessage` lines, 148 `startposition` lines, 4 `setpalette` under
        // `[misc_humannames]`, 18 `playerhideinmenu` under `[playermisc]`, 9 stray lines of the roster
        // sections, 5 of rules, 2 lobby continuation lines, 2 `tradeagreement` rows short of their numbers
        // and the `HAI_Disable` that names no seat.
        undecodedLine: 753,
        // `[allowedthings]` rows for jobs the content lacks: the retired trades 36 to 39, and the sea
        // fisher, the sea trader and the jester, which no tribe permits.
        banOfNothing: 17,
        // A `diplomacy` row toward player 20.
        relationOfNoSeat: 1,
        // A `playerneverdies` of seat 5 on a map without one.
        flagOfUnlistedSeat: 1,
        // Diplomacy rows, relation locks and seat names written again.
        repeatedRow: 75,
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
        // Self-activations, as the last action of a rule or an earlier one.
        repeat: 703,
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
        // One weather density of 500, and 84 placed people with a fight counter past full.
        clampedValue: 85,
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
          const lost = UNIT_LOSSES.reduce((sum, reason) => sum + (report?.lost[reason] ?? 0), 0);
          expect(map.script.units.length + dropped + lost, map.id).toBe(report?.sourceUnits);
        }
      },
    );

    it('name every person and monster as a job its tribe offers, which named again gives the stored fields', () => {
      const names = mapContentNamesOf(rawIrUnderTest() as ContentIr);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const people = peopleIndex(names.people);
      const counted = { figures: 0, identities: 0 };
      const moved: string[] = [];
      for (const { id, script } of maps) {
        const seatTribe = seatTribes(script);
        forEachScriptFigure(script, ({ figure, path, seat, ofAnyPeople }) => {
          const where = `${id} ${path.join('.')}`;
          if (ofAnyPeople) {
            // An identity is a person of whatever people: its job names it back, offered or not.
            counted.identities += 1;
            if ('species' in figure) return;
            const job = people.jobOf(figure);
            const again = job === undefined ? undefined : people.identityOf(job);
            if (again === undefined || figureText(again) !== figureText(figure)) moved.push(where);
            return;
          }
          counted.figures += 1;
          const own = typeof seat === 'number' ? seatTribe(seat) : undefined;
          const played = people.played(figure, own);
          if ('miss' in played) {
            moved.push(`${where}: ${played.miss}`);
            return;
          }
          const again = people.named(played, own);
          if ('miss' in again || figureText(again) !== figureText(figure)) moved.push(where);
        });
      }
      expect(moved).toEqual([]);
      expect(counted).toEqual(NAMED_PEOPLE);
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
            const used = index.usesOf(referent).some((use) => 'rule' in use && use.rule === rule.id);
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
      const content = mapContentNamesOf(rawIrUnderTest() as ContentIr);
      if (content === null) throw new Error('the IR under test has no ground rows');
      const stored = { ...STORED_NAMES, people: peopleIndex(content.people) };
      for (const map of maps) {
        const scope = { script: map.script, texts: map.texts, briefing: { pages: [] } as never };
        const names = mapNames(
          scope,
          { meta: map.meta, main: scope },
          scriptIndex(scope),
          stored,
          'pol',
          words,
        );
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
          const of: PlanPeople = { people: names.people, seatTribe: seatTribes(map.script)(plan.seat) };
          const writes = (row: PlanCondition | PlanTask, at: number, fields: readonly string[]) => {
            for (const field of fields) {
              if (planPick(row, field) === null) continue;
              counted.fields += 1;
              const back = writtenBack(plan, row, at, field, map.script, of);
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
        const editor = defaultEditorDocument(meta.listing.types, script);
        const { choice, written } = readEnding(editor, script);
        bump(readings, `${editor.kind} ${choice} ${written}`);
      }
      expect(readings).toEqual(ENDING_READINGS);
    });
  },
);

/** The corpus's computer plans: seats, their conditions and tasks, and the fields their sentences show
 *  as slots, each written back. */
const PLAN_ROWS = { seats: 772, conditions: 1385, tasks: 2546, fields: 16_478 };
/** The separator rules of the corpus, each opening a folder, and the documents they stand in: the 8th
 *  Wonder campaign's maps 3-1, 3-3 with its three sub-maps, and 3-4. */
const SEPARATORS = 30;
const SEPARATED_DOCUMENTS = 6;
/** How the corpus's 703 repeating rules are paced (MAP-FORMAT.md "Interval and pause"). */
const REPEAT_PACES: Tally = { interval: 175, pause: 10, unpaced: 518 };
/** The corpus's action rows of two lines, by shortcut. */
const SHORTCUT_PAIRS: Tally = { bothWays: 194, unlockHouse: 6, unlockJob: 6 };
/** What `readEnding` reads for the corpus, by map kind, choice and what is written for it: every
 *  scenario ends by its own rules, and a skirmish by elimination unless its rules declare a player won
 *  or lost (34 maps, among them `czarnoksieznik_z_szeolu`), where the game adds no last-one-standing
 *  rule. `battle_for_the_four_hills_multiplayer` ends by elimination beside a row waiting for a win
 *  that no rule declares. The original games' resource maps (9, among them
 *  `multiplayer_001_ressourcen`) end by a goal row of several goods, which the editor reads and writes
 *  as its goods ending. */
const ENDING_READINGS: Tally = {
  'scenario ownRules current': 157,
  'skirmish eliminate current': 25,
  'skirmish goods current': 9,
  'skirmish ownRules current': 34,
};
