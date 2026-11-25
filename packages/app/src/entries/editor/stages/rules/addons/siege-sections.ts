import { type Siege, type SiegeNumber, type SiegePart, setSiegeCell } from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { field, KEY_ATTRIBUTE, pointControl } from './fields.js';
import {
  grid,
  nameField,
  noticeFields,
  noticeLine,
  numberField,
  placeField,
  seatControl,
} from './siege-controls.js';
import type { SiegeFormContext } from './siege-form.js';
import { type Column, jobCell, numberCell, rowButton, table } from './siege-tables.js';

/** The five groups of the form, top to bottom (RULES.md section 7). */
export function siegeSections(ctx: SiegeFormContext, siege: Siege): HTMLElement[] {
  return [
    strongholdSection(ctx, siege),
    attacksSection(ctx, siege),
    targetsSection(ctx, siege),
    guardSection(ctx),
    partsSection(ctx, siege),
  ];
}

/** A titled group with its own line for what the map refused. */
function section(title: string): { readonly root: HTMLElement; readonly status: HTMLElement } {
  const root = element('section', 'editor-addon__section');
  const heading = element('h4', 'on-section');
  write(heading, title);
  const status = element('p', 'editor-addon__status');
  status.setAttribute('role', 'status');
  status.hidden = true;
  root.append(heading, status);
  return { root, status };
}

function strongholdSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words, choices } = ctx;
  const { root, status } = section(words.sections.stronghold);
  const seat = seatControl(
    ctx,
    'strongholdSeat',
    words.fields.strongholdSeat,
    { role: 'stronghold' },
    status,
  );
  const { columns } = words;
  const mix = table(ctx, {
    key: 'jobMix',
    table: { table: 'jobMix' },
    caption: words.fields.jobMix,
    rows: siege.jobMix.length,
    add: words.add.jobMix,
    status,
    columns: [
      {
        label: columns.job,
        cell: (row) =>
          jobCell(
            ctx,
            `jobMix.${row}.job`,
            (siege) => siege.jobMix[row]?.job,
            (value) => ({ table: 'jobMix', row, column: 'job', value }),
            status,
          ),
      },
      {
        label: columns.weight,
        cell: (row) =>
          numberCell(
            ctx,
            `jobMix.${row}.weight`,
            columns.weight,
            'weight',
            (siege) => siege.jobMix[row]?.weight,
            (value) => ({ table: 'jobMix', row, column: 'weight', value }),
            status,
          ),
      },
    ],
  });
  root.append(
    grid(
      field(words.fields.strongholdSeat, seat.element),
      nameField(ctx, 'keepBuilding', choices.buildings, status),
      placeField(ctx, 'keepPoint', status),
      numberField(ctx, 'keepRange', status),
      nameField(ctx, 'tribe', choices.tribes, status),
    ),
    mix,
  );
  return root;
}

function attacksSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const { columns } = words;
  const { root, status } = section(words.sections.attacks);
  const launches = siege.attacks.launches;
  const launchCell = (column: 'atSeconds' | 'landMen' | 'ships'): Column => ({
    label: columns[column],
    cell: (row) =>
      numberCell(
        ctx,
        `launches.${row}.${column}`,
        columns[column],
        column,
        (shown) => shown.attacks.launches[row]?.[column],
        (value) => ({ table: 'launches', row, column, value }),
        status,
      ),
  });
  const noticeColumn = (which: 'title' | 'detail'): Column => ({
    label: formatMessage(words.notice[which], { language: ctx.languageTag }),
    cell: (row) => noticeLine(ctx, `launches.${row}.notice`, { at: 'launch', row }, which, status),
  });
  const waveCell = (column: 'landMen' | 'ships'): Column => ({
    label: columns[column],
    cell: (row) =>
      numberCell(
        ctx,
        `waves.${row}.${column}`,
        columns[column],
        column,
        (shown) => shown.attacks.repeat.waves[row]?.[column],
        (value) => ({ table: 'waves', row, column, value }),
        status,
      ),
  });
  root.append(
    table(ctx, {
      key: 'launches',
      table: { table: 'launches' },
      caption: words.fields.launches,
      rows: launches.length,
      add: words.add.launches,
      status,
      columns: [
        launchCell('atSeconds'),
        launchCell('landMen'),
        launchCell('ships'),
        noticeColumn('title'),
        noticeColumn('detail'),
      ],
    }),
    grid(numberField(ctx, 'repeatEvery', status)),
    table(ctx, {
      key: 'waves',
      table: { table: 'waves' },
      caption: words.fields.waves,
      rows: siege.attacks.repeat.waves.length,
      add: words.add.waves,
      status,
      columns: [waveCell('landMen'), waveCell('ships')],
    }),
    grid(
      numberField(ctx, 'endDeadPct', status),
      numberField(ctx, 'endAfter', status),
      ...noticeFields(ctx, 'attackNotice', { at: 'attacks' }, words.fields.attackNotice, status),
    ),
  );
  return root;
}

function targetsSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const { columns } = words;
  const { root, status } = section(words.sections.targets);
  const cards = siege.attacks.targets.map((target, at) => {
    const card = element('div', 'editor-addon__target');
    const head = element('div', 'editor-addon__target-head');
    const name = element('h5', 'editor-addon__caption');
    write(name, formatMessage(words.targetHeading, { n: at + 1 }));
    const remove = ctx.control(
      rowButton(ctx, { table: 'targets' }, `targets.${at}.delete`, words.deleteRow, at, status),
    );
    head.append(name, remove.element);
    const seat = seatControl(ctx, `targets.${at}.seat`, columns.seat, { role: 'target', target: at }, status);
    const raider = seatControl(
      ctx,
      `targets.${at}.raider`,
      columns.raider,
      { role: 'raider', target: at },
      status,
    );
    const march = ctx.control(
      pointControl({
        key: `targets.${at}.march`,
        label: columns.march,
        read: (shown) => {
          const row = shown.attacks.targets[at];
          return row === undefined ? undefined : { x: row.x, y: row.y };
        },
        last: ctx.last,
        tip: words.pointTip,
        write: (value) =>
          ctx.commit(
            setSiegeCell(ctx.script(), { table: 'targets', row: at, column: 'march', value }),
            status,
          ),
      }),
    );
    const landing = (column: 'sea' | 'shore'): Column => ({
      label: columns[column],
      cell: (row) =>
        ctx.control(
          pointControl({
            key: `landings-${at}.${row}.${column}`,
            label: `${columns[column]} ${row + 1}`,
            read: (shown) => {
              const point = shown.attacks.targets[at]?.landings[row];
              if (point === undefined) return undefined;
              return column === 'sea' ? { x: point.spawnX, y: point.spawnY } : { x: point.x, y: point.y };
            },
            last: ctx.last,
            tip: words.pointTip,
            write: (value) =>
              ctx.commit(
                setSiegeCell(ctx.script(), { table: 'landings', target: at, row, column, value }),
                status,
              ),
          }),
        ),
    });
    card.append(
      head,
      grid(
        field(columns.seat, seat.element),
        field(columns.raider, raider.element),
        field(columns.march, march.element, words.units.hexes),
      ),
      table(ctx, {
        key: `landings-${at}`,
        table: { table: 'landings', target: at },
        caption: formatMessage(words.fields.landings, {
          seat: target.seat,
          name: ctx.names.seatName(target.seat) ?? '',
        }),
        rows: target.landings.length,
        add: words.add.landings,
        status,
        columns: [landing('sea'), landing('shore')],
      }),
    );
    return card;
  });
  const add = ctx.control(
    rowButton(ctx, { table: 'targets' }, 'targets.add', words.add.targets, null, status),
  );
  root.append(...cards, add.element);
  return root;
}

function guardSection(ctx: SiegeFormContext): HTMLElement {
  const { root, status } = section(ctx.words.sections.guard);
  const fields: readonly SiegeNumber[] = [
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
  root.append(grid(...fields.map((name) => numberField(ctx, name, status))));
  return root;
}

const PART_ORDER: readonly SiegePart[] = ['landings', 'catapults', 'builders', 'porters', 'towerGarrison'];

function partsSection(ctx: SiegeFormContext, siege: Siege): HTMLElement {
  const { words } = ctx;
  const { root, status } = section(words.sections.parts);
  for (const part of PART_ORDER) {
    const block = element('div', 'editor-addon__part');
    const head = element('div', 'editor-addon__part-head');
    const name = element('span', 'editor-addon__part-name');
    write(name, words.parts[part]);
    const toggle = createSwitch(words.parts[part], words.partNotes[part], (on) =>
      on ? ctx.partOn(part) : ctx.partOff(part),
    );
    toggle.element.setAttribute(KEY_ATTRIBUTE, `part.${part}`);
    ctx.control({
      element: toggle.element,
      show: (shown, enabled) => toggle.update(shown[part] !== undefined, enabled),
    });
    const note = element('p', 'editor-note');
    write(note, words.partNotes[part]);
    head.append(toggle.element, name);
    block.append(head, note);
    if (siege[part] !== undefined) block.append(partFields(ctx, siege, part, status));
    root.append(block);
  }
  return root;
}

function partFields(ctx: SiegeFormContext, siege: Siege, part: SiegePart, status: HTMLElement): HTMLElement {
  const { words, choices } = ctx;
  switch (part) {
    case 'landings':
      return grid(
        nameField(ctx, 'shipType', choices.ships, status),
        numberField(ctx, 'menPerShip', status),
        numberField(ctx, 'revealRange', status),
        ...noticeFields(ctx, 'landingNotice', { at: 'landings' }, words.fields.landingNotice, status),
      );
    case 'catapults':
      return grid(numberField(ctx, 'catapultTime', status));
    case 'builders':
      return grid(numberField(ctx, 'builders', status));
    case 'porters':
      return grid(
        numberField(ctx, 'porterCount', status),
        nameField(ctx, 'cartType', choices.carts, status),
        placeField(ctx, 'porterPoint', status),
        numberField(ctx, 'porterRadius', status),
      );
    case 'towerGarrison':
      return table(ctx, {
        key: 'towers',
        table: { table: 'towers' },
        caption: words.fields.towers,
        rows: siege.towerGarrison?.slots.length ?? 0,
        add: words.add.towers,
        status,
        columns: [
          {
            label: words.columns.job,
            cell: (row) =>
              jobCell(
                ctx,
                `towers.${row}.job`,
                (shown) => shown.towerGarrison?.slots[row]?.job,
                (value) => ({ table: 'towers', row, column: 'job', value }),
                status,
              ),
          },
          {
            label: words.columns.count,
            cell: (row) =>
              numberCell(
                ctx,
                `towers.${row}.count`,
                words.columns.count,
                'count',
                (shown) => shown.towerGarrison?.slots[row]?.count,
                (value) => ({ table: 'towers', row, column: 'count', value }),
                status,
              ),
          },
        ],
      });
  }
}
