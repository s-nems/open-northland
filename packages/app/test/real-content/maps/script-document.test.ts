import { existsSync } from 'node:fs';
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
  conditionNames,
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  readEnding,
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
 * Every script document the import made of an original map, over the same run's IR. The checks hold for any
 * data pack: a tally of the corpus would move with each map the pack adds or fixes.
 */

/** Reading and lowering every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;

interface ServedMap {
  readonly id: string;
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

/** The reasons the import's reports give in `part` across the corpus, sorted. */
function reasonsOf(
  reports: ReadonlyMap<string, ScriptLiftReport>,
  part: 'lost' | 'untypedLines' | 'dropped',
): string[] {
  return [...new Set([...reports.values()].flatMap((report) => Object.keys(report[part])))].sort();
}

/** What a source row may be left out for: it is broken, names what the content lacks, or says again what
 *  another row says. A reason outside these lists is a row the import stopped reading. */
const UNTYPED_LINES = ['nameUnresolved', 'playerNotASeat', 'unknownOpcode', 'valueOutOfRange'];
const DROPPED_ROWS = [
  'banOfNothing',
  'buildingOnTakenNode',
  'flagOfUnlistedSeat',
  'linkOfNoRole',
  'linkUnfit',
  'nameOfUnlistedSeat',
  'relationOfNoSeat',
  'repeatedConditionSlot',
  'repeatedRow',
  'undecodedLine',
  'unitDetailUnresolved',
  'unitNameUnresolved',
  'unitOffMap',
];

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
        const { meta, texts } = servedTextDocuments(id);
        return { id, meta, script: servedScript(id).document, texts };
      });
    }, CORPUS_TIMEOUT_MS);

    it.runIf(hasScriptLiftReports())('lose no row the game reads, and leave out only broken ones', () => {
      const reports = scriptLiftReports();
      const replaced = replacedMapIds();
      expect([...reports.keys()].filter((id) => !replaced.has(id))).toEqual(maps.map((map) => map.id));
      expect(reasonsOf(reports, 'lost')).toEqual([]);
      expect(reasonsOf(reports, 'untypedLines').filter((reason) => !UNTYPED_LINES.includes(reason))).toEqual(
        [],
      );
      expect(reasonsOf(reports, 'dropped').filter((reason) => !DROPPED_ROWS.includes(reason))).toEqual([]);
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
      const moved: string[] = [];
      for (const { id, script } of maps) {
        const seatTribe = seatTribes(script);
        forEachScriptFigure(script, ({ figure, path, seat, ofAnyPeople }) => {
          const where = `${id} ${path.join('.')}`;
          if (ofAnyPeople) {
            // An identity is a person of whatever people: its job names it back, offered or not.
            if ('species' in figure) return;
            const job = people.jobOf(figure);
            const again = job === undefined ? undefined : people.identityOf(job);
            if (again === undefined || figureText(again) !== figureText(figure)) moved.push(where);
            return;
          }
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
    });

    it('read every computer plan as sentences and write each field a sentence shows back byte for byte', async () => {
      const words = await loadEditorMessages('pol');
      let fields = 0;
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
          const text = planText(plan);
          const signals = new Set<string>(map.script.signals.map((signal) => signal.id));
          const planNames: PlanNames = {
            condition: conditionNames(plan, context),
            signal: (id) => (signals.has(id) ? { number: idNumber(id) } : undefined),
            orders: (orders) => orders,
          };
          const of: PlanPeople = { people: names.people, seatTribe: seatTribes(map.script)(plan.seat) };
          const writes = (row: PlanCondition | PlanTask, at: number, shown: readonly string[]) => {
            for (const field of shown) {
              if (planPick(row, field) === null) continue;
              fields++;
              const back = writtenBack(plan, row, at, field, map.script, of);
              if (back === null || planText(back) !== text)
                changed.push(
                  `${map.id} seat ${plan.seat} ${isPlanCondition(row) ? 'condition' : 'task'} ${at} ${field}`,
                );
            }
          };
          for (const [at, row] of plan.conditions.entries()) {
            writes(row, at, slotFields(planConditionSentence(row, plan.seat, context, planNames)));
          }
          for (const [at, task] of plan.tasks.entries()) {
            writes(task, at, slotFields(planTaskSentence(task, plan.seat, context, planNames)));
          }
        }
      }
      expect(changed).toEqual([]);
      expect(fields).toBeGreaterThan(0);
    });

    it('read the ending each map plays as the one its editor shows, with nothing left to write', () => {
      const stale = maps.flatMap(({ id, meta, script }) => {
        const editor = defaultEditorDocument(meta.listing.types, script);
        const { choice, written } = readEnding(editor, script);
        return written === 'current' ? [] : [`${id}: ${editor.kind} ${choice} ${written}`];
      });
      expect(stale).toEqual([]);
    });
  },
);
