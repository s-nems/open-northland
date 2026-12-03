import type { MapNode } from '@open-northland/data';
import {
  type Siege,
  type SiegeNumber,
  type SiegePart,
  type SiegeRefusal,
  setSiegeCell,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../../controls/control-key.js';
import { createNote, type Note, noteLine } from '../../../../controls/note.js';
import { pointControl } from '../../form/fields.js';
import { type FormSection, shapeOf } from '../../form/form.js';
import { grid, pointField, section, typedTexts } from '../../form/parts.js';
import {
  nameField,
  numberField,
  placeField,
  seatField,
  siegeNoticeFields,
  siegeNoticeLine,
} from './controls.js';
import type { SiegeFormContext } from './form.js';
import { landingKey, landingsKey, marchKey } from './point-keys.js';
import { type Column, idleWithoutLandings, jobColumn, numberColumn, rowButton, table } from './tables.js';

/** The five groups of the form, top to bottom. Each draws anew when it may change
 *  or not, or when its rows or parts change; the attacks also when the targets do, which bound the
 *  men of an attack. */
export function siegeSections(ctx: SiegeFormContext): readonly FormSection<Siege>[] {
  return [
    {
      shape: (siege, on) => shapeOf(on, siege.soldierMix.length),
      build: (siege) => strongholdSection(ctx, siege),
    },
    {
      shape: (siege, on) =>
        shapeOf(
          on,
          siege.attacks.launches.length,
          siege.attacks.repeat.waves.length,
          siege.attacks.targets.length,
        ),
      build: (siege) => attacksSection(ctx, siege),
    },
    {
      shape: (siege, on) =>
        shapeOf(
          on,
          siege.attacks.targets.map((target) => target.landings?.length ?? 0),
        ),
      build: (siege) => targetsSection(ctx, siege),
    },
    { shape: (_siege, on) => shapeOf(on), build: () => guardSection(ctx) },
    {
      shape: (siege, on) =>
        shapeOf(
          on,
          PART_ORDER.map((part) => siege[part] !== undefined),
          siege.towerGarrison?.posts.length ?? 0,
        ),
      build: (siege) => partsSection(ctx, siege),
    },
  ];
}

/** The line that says the ships wait while the landings are off. */
function landingsOffLine(ctx: SiegeFormContext): HTMLElement {
  const line = element('p', 'editor-addon__idle-note');
  write(line, ctx.words.landingsOff);
  ctx.control({ element: line, show: (siege) => setHidden(line, siege.landings !== undefined) });
  return line;
}

function strongholdSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words, choices } = ctx;
  const root = section(words.sections.stronghold, words.sectionNotes.stronghold);
  const keepPoint = placeField(ctx, 'keepPoint');
  const hint = element('p', 'editor-note editor-addon__hint');
  write(hint, ctx.form.coordinatesHint);
  keepPoint.append(hint);
  root.append(
    grid(
      seatField(ctx, 'strongholdSeat', words.fields.strongholdSeat, { role: 'stronghold' }),
      nameField(ctx, 'keepHouseType', choices.buildings),
      keepPoint,
      numberField(ctx, 'keepRange'),
      nameField(ctx, 'tribe', choices.tribes),
    ),
    table(ctx, {
      key: 'soldierMix',
      table: { table: 'soldierMix' },
      words: words.tables.soldierMix,
      caption: () => words.fields.soldierMix,
      rows: siege.soldierMix.length,
      columns: [
        jobColumn(
          ctx,
          (shown, row) => shown.soldierMix[row],
          (row, value) => ({ table: 'soldierMix', row, column: 'job', value }),
        ),
        numberColumn(
          ctx,
          siege,
          words.columns.weight,
          'weight',
          (shown, row) => shown.soldierMix[row]?.weight,
          (row, value) => ({ table: 'soldierMix', row, column: 'weight', value }),
        ),
      ],
    }),
  );
  return root;
}

function attacksSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const { columns } = words;
  const root = section(words.sections.attacks, words.sectionNotes.attacks);
  const launch = (column: 'atSeconds' | 'landPeople' | 'ships'): Column =>
    numberColumn(
      ctx,
      siege,
      columns[column],
      column,
      (shown, row) => shown.attacks.launches[row]?.[column],
      (row, value) => ({ table: 'launches', row, column, value }),
      { ships: column === 'ships' },
    );
  const notice = (which: 'title' | 'description'): Column => ({
    label: formatMessage(ctx.form.notice[which], { language: ctx.languageTag }),
    key: which,
    cell: (key, row, note) => siegeNoticeLine(ctx, key, { at: 'launch', row }, which, note),
  });
  const wave = (column: 'landPeople' | 'ships'): Column =>
    numberColumn(
      ctx,
      siege,
      columns[column],
      column,
      (shown, row) => shown.attacks.repeat.waves[row]?.[column],
      (row, value) => ({ table: 'waves', row, column, value }),
      { ships: column === 'ships' },
    );
  root.append(
    landingsOffLine(ctx),
    table(ctx, {
      key: 'launches',
      table: { table: 'launches' },
      words: words.tables.launches,
      caption: () => words.fields.launches,
      rows: siege.attacks.launches.length,
      columns: [
        launch('atSeconds'),
        launch('landPeople'),
        launch('ships'),
        notice('title'),
        notice('description'),
      ],
    }),
    grid(numberField(ctx, 'repeatEvery')),
    table(ctx, {
      key: 'waves',
      table: { table: 'waves' },
      words: words.tables.waves,
      caption: () => words.fields.waves,
      rows: siege.attacks.repeat.waves.length,
      columns: [wave('landPeople'), wave('ships')],
    }),
    grid(
      numberField(ctx, 'endDeadPct'),
      numberField(ctx, 'endAfter'),
      ...siegeNoticeFields(ctx, 'attackNotice', { at: 'attacks' }, words.fields.attackNotice),
    ),
  );
  return root;
}

/** A point cell of a target's landing: where the ship appears at sea, or where it lands its men. */
function landingCell(ctx: SiegeFormContext, target: number, side: 'sea' | 'shore'): Column['cell'] {
  return (key, row, note) =>
    ctx.control(
      pointControl<Siege>({
        key,
        label: `${ctx.words.columns[side]} ${row + 1}`,
        read: (siege) => {
          const point = siege.attacks.targets[target]?.landings?.[row];
          if (point === undefined) return undefined;
          return side === 'sea' ? point.spawn : point.at;
        },
        last: ctx.last,
        tip: ctx.form.pointTip,
        note,
        texts: typedTexts(ctx.form, 'point'),
        write: (value) =>
          ctx.commit(
            setSiegeCell(
              ctx.script(),
              { table: 'landings', target, row, column: side, value },
              ctx.names.people,
            ),
            note,
          ),
        unset: () => ctx.unset(landingKey(target, row, side)),
        unsetMark: ctx.form.unset,
        settled: () => ctx.settle(landingKey(target, row, side)),
        pick: ctx.pick(`${ctx.words.columns[side]} ${target + 1}.${row + 1}`),
      }),
    );
}

function targetCard(ctx: SiegeFormContext, at: number, landings: number): HTMLElement {
  const { words } = ctx;
  const { columns } = words;
  const card = element('div', 'editor-addon__target');
  const name = element('h5', 'editor-addon__caption');
  write(name, formatMessage(words.targetHeading, { n: at + 1 }));
  const march = pointField<Siege, SiegeRefusal>(
    ctx,
    marchKey(at),
    columns.march,
    (siege) => {
      const row = siege.attacks.targets[at];
      return row?.at;
    },
    (value: MapNode, note: Note) =>
      ctx.commit(
        setSiegeCell(ctx.script(), { table: 'targets', row: at, column: 'march', value }, ctx.names.people),
        note,
      ),
  );
  const landingTable = table(ctx, {
    key: landingsKey(at),
    table: { table: 'landings', target: at },
    words: words.tables.landings,
    caption: (siege) => {
      const seat = siege.attacks.targets[at]?.seat ?? 0;
      return formatMessage(words.fields.landings, { seat: ctx.names.seatText(seat, 'oblique') });
    },
    rows: landings,
    columns: [
      { label: columns.sea, key: 'sea', cell: landingCell(ctx, at, 'sea') },
      { label: columns.shore, key: 'shore', cell: landingCell(ctx, at, 'shore') },
    ],
    added: (row) => ctx.markUnset([landingKey(at, row, 'sea'), landingKey(at, row, 'shore')]),
    deleted: (row) => ctx.landingDeleted(at, row),
  });
  idleWithoutLandings(ctx, landingTable);
  // The delete button comes last in the order of the keyboard; the card's corner shows it.
  const removeNote = createNote();
  const remove = ctx.control(
    rowButton(ctx, {
      table: { table: 'targets' },
      key: `targets.${at}.delete`,
      words: words.tables.targets,
      row: at,
      note: removeNote,
      rowKey: (row) => `targets.${row}`,
      deleted: () => ctx.targetDeleted(at),
    }),
  );
  card.setAttribute('data-row', `targets.${at}`);
  card.append(
    name,
    grid(
      seatField(ctx, `targets.${at}.seat`, columns.seat, { role: 'target', target: at }),
      seatField(ctx, `targets.${at}.raider`, columns.raider, { role: 'raider', target: at }),
      march,
    ),
    landingTable,
    remove.element,
    removeNote.element,
  );
  return card;
}

function targetsSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const root = section(words.sections.targets, words.sectionNotes.targets);
  const cards = siege.attacks.targets.map((target, at) => targetCard(ctx, at, target.landings?.length ?? 0));
  const addNote = createNote();
  const add = ctx.control(
    rowButton(ctx, {
      table: { table: 'targets' },
      key: 'targets.add',
      words: words.tables.targets,
      row: null,
      note: addNote,
      rowKey: (row) => `targets.${row}`,
      added: (row) => ctx.markUnset([marchKey(row)]),
    }),
  );
  root.append(landingsOffLine(ctx), ...cards, add.element, addNote.element);
  return root;
}

const GUARD_FIELDS: readonly SiegeNumber[] = [
  'guardBase',
  'guardStep',
  'guardStepTime',
  'guardMax',
  'refillEvery',
  'refillBase',
  'refillStep',
  'refillStepTime',
  'refillMax',
];

function guardSection(ctx: SiegeFormContext): HTMLElement {
  const root = section(ctx.words.sections.guard, ctx.words.sectionNotes.guard);
  root.append(grid(...GUARD_FIELDS.map((name) => numberField(ctx, name))));
  return root;
}

const PART_ORDER: readonly SiegePart[] = ['landings', 'catapults', 'builders', 'porters', 'towerGarrison'];

function partsSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const root = section(words.sections.parts, words.sectionNotes.parts);
  for (const part of PART_ORDER) {
    const block = element('div', 'editor-addon__part');
    const head = element('label', 'editor-addon__part-head');
    const name = element('span', 'editor-addon__part-name');
    write(name, words.parts[part]);
    const note = createNote();
    const toggle = createSwitch(words.parts[part], words.partNotes[part], (on) =>
      on ? ctx.partOn(part, note) : ctx.partOff(part, note),
    );
    toggle.element.setAttribute(KEY_ATTRIBUTE, `part.${part}`);
    ctx.control({
      element: toggle.element,
      show: (shown, enabled) => toggle.update(shown[part] !== undefined, enabled),
    });
    const about = noteLine(words.partNotes[part]);
    head.append(toggle.element, name);
    block.append(head, note.element, about);
    note.clearsOnLeaving(block);
    if (siege[part] !== undefined) block.append(partFields(ctx, siege, part));
    root.append(block);
  }
  return root;
}

function partFields(ctx: SiegeFormContext, siege: Siege, part: SiegePart): HTMLElement {
  const { words, choices } = ctx;
  switch (part) {
    case 'landings':
      return grid(
        nameField(ctx, 'shipType', choices.ships),
        numberField(ctx, 'peoplePerShip'),
        numberField(ctx, 'revealRange'),
        ...siegeNoticeFields(ctx, 'landingNotice', { at: 'landings' }, words.fields.landingNotice),
      );
    case 'catapults':
      return grid(numberField(ctx, 'catapultTime'));
    case 'builders':
      return grid(numberField(ctx, 'builders'));
    case 'porters':
      return grid(
        numberField(ctx, 'porterCount'),
        nameField(ctx, 'cartType', choices.carts),
        placeField(ctx, 'porterPoint'),
        numberField(ctx, 'porterRange'),
      );
    case 'towerGarrison':
      return table(ctx, {
        key: 'towers',
        table: { table: 'towers' },
        words: words.tables.towers,
        caption: () => words.fields.towers,
        rows: siege.towerGarrison?.posts.length ?? 0,
        columns: [
          jobColumn(
            ctx,
            (shown, row) => shown.towerGarrison?.posts[row],
            (row, value) => ({ table: 'towers', row, column: 'job', value }),
          ),
          numberColumn(
            ctx,
            siege,
            words.columns.count,
            'count',
            (shown, row) => shown.towerGarrison?.posts[row]?.count,
            (row, value) => ({ table: 'towers', row, column: 'count', value }),
          ),
        ],
      });
  }
}
