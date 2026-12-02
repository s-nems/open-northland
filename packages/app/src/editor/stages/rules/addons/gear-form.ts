import { GEAR_SCHEDULE_BOUNDS } from '@open-northland/data';
import {
  addGearGood,
  addGearRow,
  addWeaponUpgrade,
  blankGearSchedule,
  deleteGearRow,
  type GearRefusal,
  type GearSchedule,
  type GearTable,
  gearColumnBounds,
  gearDeleteRefusal,
  gearNotice,
  gearTableState,
  setGearCell,
  setGearNotice,
  setGearSeat,
  switchGearSchedule,
} from '@open-northland/editor/rules';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createNote, type Note } from '../../../controls/note.js';
import { type Control, field, selectControl } from '../form/fields.js';
import {
  type AddonForm,
  type AddonFormDeps,
  createAddonForm,
  type FormContext,
  type FormEdit,
  shapeOf,
} from '../form/form.js';
import { goodsList, seatToggles } from '../form/lists.js';
import { choicesOf, grid, noticeFields, rangedLabel, section } from '../form/parts.js';
import { numberCell, numberColumn, rowsTable, tableButton } from '../form/tables.js';

type GearWords = EditorMessages['rules']['addons']['gearSchedule'];
type GearContext = FormContext<GearSchedule, GearRefusal>;

const { minEntries, steps: mostSteps } = GEAR_SCHEDULE_BOUNDS;

/**
 * The „Dostawy uzbrojenia w czasie” form: the seats whose soldiers get the gear,
 * then the deliveries in order of time, each with its time, its notice, its grants and its weapon
 * upgrades. The game's map escalation hands them out (`sim` `map-escalation/gear.ts`).
 */
export function createGearForm(deps: AddonFormDeps & { readonly openPlayers: () => void }): AddonForm {
  const words = deps.words.gearSchedule;
  const { scope } = deps;
  return createAddonForm<GearSchedule, GearRefusal>(deps, {
    key: 'gearSchedule',
    name: deps.words.kinds.gearSchedule.name,
    note: deps.words.kinds.gearSchedule.note,
    read: () => scope.script.modules.gearSchedule,
    blank: () => blankGearSchedule(scope.script),
    watched: () => [scope.texts, scope.script.seats],
    switchOn: (gear) => switchGearSchedule(scope.script, gear),
    switchOff: () => switchGearSchedule(scope.script, null),
    filled: () => [],
    refusal: (refused, params) =>
      formatMessage(words.refusals[refused], { max: GEAR_SCHEDULE_BOUNDS.seats, ...params }),
    sections: (ctx) => [
      { shape: (_gear, on) => shapeOf(on), build: () => seatsSection(ctx, words) },
      {
        shape: () => '',
        build: () => section(words.sections.steps, words.sectionNotes.steps),
      },
      // One group per place of a delivery, so an edit of one delivery's lists draws that one anew.
      ...Array.from({ length: mostSteps }, (_, at) => ({
        shape: (gear: GearSchedule, on: boolean) => {
          const step = gear.steps[at];
          return step === undefined
            ? ''
            : shapeOf(on, step.grants?.length ?? 0, step.weaponUpgrades?.length ?? 0);
        },
        build: (gear: GearSchedule) => {
          const step = gear.steps[at];
          return step === undefined
            ? element('div', '')
            : stepCard(ctx, words, at, step.grants?.length ?? 0, step.weaponUpgrades?.length ?? 0);
        },
      })),
      { shape: (_gear, on) => shapeOf(on), build: () => addStepSection(ctx, words) },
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

/** The upgrade a new row of step `step` offers: the first weapon of the list no upgrade of the step
 *  takes yet, to the weapon after it; null when every weapon has one. */
function newUpgrade(ctx: GearContext, step: number): { readonly from: string; readonly to: string } | null {
  const { weapons } = ctx.choices;
  const taken =
    ctx.script().modules.gearSchedule?.steps[step]?.weaponUpgrades?.map((each) => each.from) ?? [];
  const at = weapons.findIndex((weapon) => !taken.includes(weapon.slug));
  const from = weapons[at];
  const to = weapons[(at + 1) % weapons.length];
  return from === undefined || to === undefined || to === from ? null : { from: from.slug, to: to.slug };
}

/** The add button of a list (`row` null) or the delete button of its row `row`. */
function button(
  ctx: GearContext,
  words: GearWords,
  options: {
    readonly table: Exclude<GearTable, { table: 'goods' }>;
    /** The key of the list, which its rows' keys extend. */
    readonly key: string;
    readonly row: number | null;
    readonly note: Note;
  },
): Control<GearSchedule> {
  const { table, key, row, note } = options;
  const rowKey = (at: number) => `${key}.${at}`;
  const add = (): FormEdit<GearRefusal> => {
    if (table.table !== 'upgrades') return addGearRow(ctx.script(), table);
    const upgrade = newUpgrade(ctx, table.step);
    if (upgrade === null) throw new Error('editor: no weapon left to upgrade');
    return addWeaponUpgrade(ctx.script(), table.step, upgrade);
  };
  const addReason = (): string => {
    const refused = reasonOf(ctx, words, table, gearTableState(ctx.script(), table).addRefused);
    if (refused !== '' || table.table !== 'upgrades') return refused;
    return newUpgrade(ctx, table.step) === null ? words.allUpgraded : '';
  };
  return tableButton(ctx, {
    key: row === null ? `${key}.add` : `${rowKey(row)}.delete`,
    words: words.tables[table.table],
    row,
    note,
    rowKey,
    refused: () =>
      row === null ? addReason() : reasonOf(ctx, words, table, gearDeleteRefusal(ctx.script(), table, row)),
    count: () => gearTableState(ctx.script(), table).count,
    edit: () => (row === null ? add() : deleteGearRow(ctx.script(), table, row)),
  });
}

function addStepSection(ctx: GearContext, words: GearWords): HTMLElement {
  const root = element('div', 'editor-addon__adds');
  const note = createNote();
  const add = ctx.control(button(ctx, words, { table: { table: 'steps' }, key: 'steps', row: null, note }));
  root.append(add.element, note.element);
  return root;
}

const stepTimes = (ctx: GearContext) =>
  ctx.script().modules.gearSchedule?.steps.map((step) => step.atSeconds) ?? [];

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
  // A retimed delivery takes its place in order of time, and the focus goes with it.
  const time = numberCell(ctx, {
    key: `steps.${at}.atSeconds`,
    row: at,
    note: timeNote,
    label: words.fields.atSeconds,
    bounds: () => gearColumnBounds('atSeconds'),
    read: (gear) => gear.steps[at]?.atSeconds,
    edit: (value) => setGearCell(ctx.script(), { table: 'steps', row: at, column: 'atSeconds', value }),
    retiming: { table: 'steps', times: () => stepTimes(ctx) },
  });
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
              read: (gear) => gear.steps[at]?.grants?.[row]?.goods ?? [],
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
      ...(['chancePct', 'extraChancePct'] as const).map((column) =>
        numberColumn(ctx, {
          label: columns[column],
          column,
          heading: gearColumnBounds(column),
          bounds: () => gearColumnBounds(column),
          read: (gear, row) => gear.steps[at]?.grants?.[row]?.[column],
          edit: (row, value) => setGearCell(ctx.script(), { table: 'grants', step: at, row, column, value }),
        }),
      ),
    ],
    button: (row, note) => button(ctx, words, { table: grantTable, key: grantsKey, row, note }),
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
          read: (gear) => gear.steps[at]?.weaponUpgrades?.[row]?.[column],
          choices: () => choicesOf(ctx.choices.weapons),
          unknown: (name) => formatMessage(ctx.form.missingName, { name }),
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
    button: (row, note) => button(ctx, words, { table: upgradeTable, key: upgradesKey, row, note }),
  });
  // The delete button comes last in the order of the keyboard; the card's corner shows it.
  const removeNote = createNote();
  const remove = ctx.control(
    button(ctx, words, { table: { table: 'steps' }, key: 'steps', row: at, note: removeNote }),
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
        (which, text, kept) =>
          setGearNotice(ctx.script(), ctx.strings(), at, which, ctx.language, text, kept),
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
