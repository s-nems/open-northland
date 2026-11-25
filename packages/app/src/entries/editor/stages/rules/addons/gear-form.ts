import { MAP_GEAR_SCHEDULE_BOUNDS } from '@open-northland/data';
import {
  addGearGood,
  addGearRow,
  blankGearSchedule,
  deleteGearRow,
  type GearCell,
  type GearNumberColumn,
  type GearRefusal,
  type GearSchedule,
  type GearTable,
  gearColumnBounds,
  gearNotice,
  gearTableState,
  setGearCell,
  setGearNotice,
  setGearSeat,
  switchGearSchedule,
} from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText } from './clock.js';
import { type Control, createNote, field, type Note, numberControl, selectControl } from './fields.js';
import { type AddonForm, type AddonFormDeps, createAddonForm, type FormContext } from './form.js';
import { goodsList, seatToggles } from './lists.js';
import { choicesOf, grid, noticeFields, rangedLabel, section, typedTexts } from './parts.js';
import { rowsTable, tableButton } from './tables.js';

type GearWords = EditorMessages['rules']['addons']['gearSchedule'];
type GearContext = FormContext<GearSchedule, GearRefusal>;

const { minEntries } = MAP_GEAR_SCHEDULE_BOUNDS;
const key = (...values: readonly unknown[]) => JSON.stringify(values);

/**
 * The „Dostawy uzbrojenia w czasie” form (RULES.md section 7): the seats whose soldiers get the gear,
 * then the deliveries in order of time, each with its time, its notice, its grants and its weapon
 * upgrades. The game's map escalation hands them out (`sim` `map-escalation/gear.ts`).
 */
export function createGearForm(deps: AddonFormDeps & { readonly openPlayers: () => void }): AddonForm {
  const words = deps.words.gearSchedule;
  const scope = deps.model.main;
  return createAddonForm<GearSchedule, GearRefusal>(deps, {
    key: 'gearSchedule',
    name: deps.words.kinds.gearSchedule.name,
    note: deps.words.kinds.gearSchedule.note,
    read: () => scope.script.modules.gearSchedule,
    blank: () => blankGearSchedule(scope.script),
    watched: () => [scope.strings, scope.script.seats],
    switchOn: (gear) => switchGearSchedule(scope.script, gear),
    switchOff: () => switchGearSchedule(scope.script, null),
    filled: () => [],
    refusal: (refused, params) => formatMessage(words.refusals[refused], params),
    sections: (ctx) => [
      {
        shape: (_gear, on) => key(on),
        build: () => seatsSection(ctx, words),
      },
      {
        shape: (gear, on) =>
          key(
            on,
            gear.steps.map((step) => [step.grants.length, step.weaponUpgrades.length]),
          ),
        build: (gear) => stepsSection(ctx, words, gear),
      },
    ],
    needs: { text: words.needsSeats, action: { label: deps.words.form.toPlayers, run: deps.openPlayers } },
    writesTexts: true,
  });
}

function seatsSection(ctx: GearContext, words: GearWords): HTMLElement {
  const root = section(words.sections.seats, words.sectionNotes.seats);
  root.append(
    seatToggles(ctx, {
      key: 'seats',
      label: words.fields.seats,
      read: (gear) => gear.seats,
      least: { count: minEntries, why: words.lastSeat },
      write: (seat, on, note) => ctx.commit(setGearSeat(ctx.script(), seat, on), note),
    }),
  );
  return root;
}

/** The words of a refused add or delete: why the list keeps its last row, or the refusal itself. */
function reasonOf(ctx: GearContext, words: GearWords, table: GearTable, refused: GearRefusal | null): string {
  if (refused === null) return '';
  if (refused === 'last') return table.table === 'steps' ? words.tables.steps.last : words.lastGood;
  return ctx.refusal(refused, { max: gearTableState(ctx.script(), table).max });
}

/** Why row `row` of `table` may not go: the list keeps its least, or the step would give nothing. */
function deleteRefusal(gear: GearSchedule, table: GearTable, count: number, min: number): GearRefusal | null {
  if (count <= min) return 'last';
  if (table.table !== 'grants' && table.table !== 'upgrades') return null;
  const step = gear.steps[table.step];
  const other = table.table === 'grants' ? step?.weaponUpgrades.length : step?.grants.length;
  return count === 1 && other === 0 ? 'givesNothing' : null;
}

function button(
  ctx: GearContext,
  words: GearWords,
  table: Exclude<GearTable, { table: 'goods' }>,
  buttonWords: { readonly add: string; readonly remove: string },
  row: number | null,
  note: Note,
  rowKey: (row: number) => string,
  key: string,
): Control<GearSchedule> {
  return tableButton(ctx, {
    key: row === null ? `${key}.add` : `${rowKey(row)}.delete`,
    words: buttonWords,
    row,
    note,
    rowKey,
    refused() {
      const state = gearTableState(ctx.script(), table);
      const gear = ctx.script().modules.gearSchedule;
      const refused =
        row === null
          ? state.addRefused
          : gear === undefined
            ? null
            : deleteRefusal(gear, table, state.count, state.min);
      return reasonOf(ctx, words, table, refused);
    },
    count: () => gearTableState(ctx.script(), table).count,
    edit: () => (row === null ? addGearRow(ctx.script(), table) : deleteGearRow(ctx.script(), table, row)),
  });
}

/** A number of a list's row, its label carrying the bounds the author keeps. */
function numberCell(
  ctx: GearContext,
  label: string,
  column: GearNumberColumn,
  read: (gear: GearSchedule, row: number) => number | undefined,
  cell: (row: number, value: number) => GearCell,
  moved?: (row: number, value: number) => void,
) {
  const clock = column === 'atSeconds';
  return (key: string, row: number, note: Note): Control<GearSchedule> =>
    ctx.control(
      numberControl<GearSchedule>({
        key,
        label: `${label} ${row + 1}`,
        read: (gear) => read(gear, row),
        bounds: () => gearColumnBounds(column),
        tip: clock ? ctx.form.timeTip : ctx.form.bounds,
        note,
        texts: typedTexts(ctx.form, clock ? 'time' : 'number'),
        clock,
        write: (value) => {
          const params = clock ? sameTimeParams(ctx, row, value) : {};
          if (ctx.commit(setGearCell(ctx.script(), cell(row, value)), note, params)) moved?.(row, value);
        },
      }),
    );
}

/** Which delivery has the time delivery `row` would take, as a refusal names it. */
function sameTimeParams(ctx: GearContext, row: number, value: number) {
  const steps = ctx.script().modules.gearSchedule?.steps ?? [];
  return {
    n: steps.findIndex((step, at) => at !== row && step.atSeconds === value) + 1,
    time: clockText(value),
  };
}

function stepsSection(ctx: GearContext, words: GearWords, gear: GearSchedule): HTMLElement {
  const root = section(words.sections.steps, words.sectionNotes.steps);
  const cards = gear.steps.map((step, at) =>
    stepCard(ctx, words, at, step.grants.length, step.weaponUpgrades.length),
  );
  const addNote = createNote();
  const add = ctx.control(
    button(
      ctx,
      words,
      { table: 'steps' },
      words.tables.steps,
      null,
      addNote,
      (row) => `steps.${row}`,
      'steps',
    ),
  );
  root.append(...cards, add.element, addNote.element);
  return root;
}

function stepCard(
  ctx: GearContext,
  words: GearWords,
  at: number,
  grants: number,
  upgrades: number,
): HTMLElement {
  const { columns } = words;
  const card = element('div', 'editor-addon__target');
  card.setAttribute('data-row', `steps.${at}`);
  const heading = element('h5', 'editor-addon__caption');
  write(heading, formatMessage(words.stepHeading, { n: at + 1 }));
  const timeNote = createNote();
  const time = numberCell(
    ctx,
    words.fields.atSeconds,
    'atSeconds',
    (gear, row) => gear.steps[row]?.atSeconds,
    (row, value) => ({ table: 'steps', row, column: 'atSeconds', value }),
    // A retimed delivery takes its place in order of time, and the focus goes with it.
    (row, value) => {
      const to = ctx.script().modules.gearSchedule?.steps.findIndex((step) => step.atSeconds === value);
      if (to !== undefined && to >= 0) ctx.follow('steps', row, to);
    },
  )(`steps.${at}.atSeconds`, at, timeNote);
  const grantsKey = `steps.${at}.grants`;
  const grantTable = { table: 'grants', step: at } as const;
  const grantsTable = rowsTable(ctx, {
    key: grantsKey,
    caption: () => words.fields.grants,
    rows: grants,
    columns: [
      {
        label: columns.goods,
        key: 'goods',
        cell: (key, row, note) =>
          ctx.control(
            goodsList(ctx, {
              key,
              label: `${columns.goods} ${row + 1}`,
              choices: ctx.choices.equipment,
              read: (gear) => gear.steps[at]?.grants[row]?.goods ?? [],
              least: { count: minEntries, why: words.lastGood },
              add: (good, line) => ctx.commit(addGearGood(ctx.script(), at, row, good), line),
              remove: (index, line) =>
                ctx.commit(
                  deleteGearRow(ctx.script(), { table: 'goods', step: at, grant: row }, index),
                  line,
                ),
              note,
            }),
          ),
      },
      ...(['chancePct', 'extraChancePct'] as const).map((column) => ({
        label: rangedLabel(ctx.form, columns[column], gearColumnBounds(column), false),
        key: column,
        cell: numberCell(
          ctx,
          columns[column],
          column,
          (gear, row) => gear.steps[at]?.grants[row]?.[column],
          (row, value) => ({ table: 'grants', step: at, row, column, value }),
        ),
      })),
    ],
    button: (row, note, rowKey) =>
      button(ctx, words, grantTable, words.tables.grants, row, note, rowKey, grantsKey),
  });
  const grantsNote = element('p', 'editor-note editor-addon__hint');
  write(grantsNote, words.grantsNote);
  const upgradesKey = `steps.${at}.upgrades`;
  const upgradeTable = { table: 'upgrades', step: at } as const;
  const weapon = (column: 'from' | 'to') => ({
    label: columns[column],
    key: column,
    cell: (key: string, row: number, note: Note) =>
      ctx.control(
        selectControl<GearSchedule>({
          key,
          label: `${columns[column]} ${row + 1}`,
          read: (gear) => gear.steps[at]?.weaponUpgrades[row]?.[column],
          choices: () => choicesOf(ctx.choices.weapons),
          write: (value) =>
            ctx.commit(setGearCell(ctx.script(), { table: 'upgrades', step: at, row, column, value }), note),
        }),
      ),
  });
  const upgradesTable = rowsTable(ctx, {
    key: upgradesKey,
    caption: () => words.fields.upgrades,
    rows: upgrades,
    columns: [weapon('from'), weapon('to')],
    button: (row, note, rowKey) =>
      button(ctx, words, upgradeTable, words.tables.upgrades, row, note, rowKey, upgradesKey),
  });
  // The delete button comes last in the order of the keyboard; the card's corner shows it.
  const removeNote = createNote();
  const remove = ctx.control(
    button(
      ctx,
      words,
      { table: 'steps' },
      words.tables.steps,
      at,
      removeNote,
      (row) => `steps.${row}`,
      'steps',
    ),
  );
  card.append(
    heading,
    grid(
      field(
        rangedLabel(ctx.form, words.fields.atSeconds, gearColumnBounds('atSeconds'), true),
        time.element,
        null,
        timeNote,
      ).element,
      ...noticeFields(
        ctx,
        `steps.${at}.notice`,
        words.fields.notice,
        (gear) => gearNotice(gear, at),
        (which, text, note) =>
          ctx.commit(setGearNotice(ctx.script(), ctx.strings(), at, which, ctx.language, text), note),
      ),
    ),
    grantsTable,
    grantsNote,
    upgradesTable,
    remove.element,
    removeNote.element,
  );
  return card;
}
