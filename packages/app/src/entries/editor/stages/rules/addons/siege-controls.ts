import { MAP_SIEGE_BOUNDS } from '@open-northland/data';
import {
  type Bounds,
  type ModuleNode,
  type NoticeAt,
  type Siege,
  type SiegeName,
  type SiegeNumber,
  type SiegePlace,
  type SiegeRole,
  seatOf,
  setSiegeName,
  setSiegeNotice,
  setSiegeNumber,
  setSiegePlace,
  setSiegeSeat,
  siegeBounds,
  siegeName,
  siegeNotice,
  siegeNumber,
  siegePlace,
  siegeRoles,
  siegeUnit,
} from '@open-northland/editor/rules';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { ContentChoice } from './choices.js';
import { clockText } from './clock.js';
import {
  type Control,
  createNote,
  field,
  type Note,
  numberControl,
  pointControl,
  selectControl,
  type TypedTexts,
  textControl,
} from './fields.js';
import type { SiegeFormContext } from './siege-form.js';

// The siege form's fields, each a control of one value of the siege committed as one edit.

export function grid(...fields: HTMLElement[]): HTMLElement {
  const root = element('div', 'editor-addon__grid');
  root.append(...fields);
  return root;
}

/** A titled group that opens with one sentence of what it sets in the game. */
export function section(title: string, sentence: string): HTMLElement {
  const root = element('section', 'editor-addon__section');
  const heading = element('h4', 'on-section');
  write(heading, title);
  const lead = element('p', 'editor-note editor-addon__lead');
  write(lead, sentence);
  root.append(heading, lead);
  return root;
}

/** What a number field says of a value it cut or could not read. */
export function typedTexts(ctx: SiegeFormContext, kind: 'number' | 'time' | 'point'): TypedTexts {
  const { input } = ctx.words;
  return { clamped: input.clamped, unread: input[kind] };
}

/** A label with the bounds the author has to keep: up to the most, or from the least and up to the
 *  most; a time shows only a least above the shortest interval. */
export function rangedLabel(
  ctx: SiegeFormContext,
  label: string,
  { min, max }: Bounds,
  clock: boolean,
): string {
  const { ranges } = ctx.words;
  if (clock)
    return min > MAP_SIEGE_BOUNDS.interval
      ? formatMessage(ranges.from, { label, min: clockText(min) })
      : label;
  return formatMessage(min === 0 ? ranges.to : ranges.between, { label, min, max });
}

export function numberField(ctx: SiegeFormContext, name: SiegeNumber): HTMLElement {
  const { words } = ctx;
  const unit = siegeUnit(name);
  const clock = unit === 'seconds';
  const note = createNote();
  const control = numberControl({
    key: name,
    label: words.fields[name],
    read: (siege) => siegeNumber(siege, name),
    bounds: (siege) => siegeBounds(siege, name),
    tip: clock ? words.timeTip : words.bounds,
    note,
    texts: typedTexts(ctx, clock ? 'time' : 'number'),
    clock,
    write: (value) => ctx.commit(setSiegeNumber(ctx.script(), name, value), note),
  });
  const shown = field(words.fields[name], control.element, clock ? null : words.units[unit], note);
  ctx.control({
    element: control.element,
    show(siege, enabled) {
      control.show(siege, enabled);
      // A bound that follows another field, as the refill's start and most do, shows as it moves.
      write(shown.label, rangedLabel(ctx, words.fields[name], siegeBounds(siege, name), clock));
    },
  });
  return shown.element;
}

export const choicesOf = (list: readonly ContentChoice[]): DropdownChoice<string>[] =>
  list.map((choice) => ({ id: choice.slug, label: choice.name }));

export function nameField(
  ctx: SiegeFormContext,
  name: SiegeName,
  list: readonly ContentChoice[],
): HTMLElement {
  const label = ctx.words.fields[name];
  const note = createNote();
  const control = ctx.control(
    selectControl({
      key: name,
      label,
      read: (siege) => siegeName(siege, name),
      choices: () => choicesOf(list),
      write: (slug) => ctx.commit(setSiegeName(ctx.script(), name, slug), note),
    }),
  );
  return field(label, control.element, null, note).element;
}

/** A point of the map with the mark the form keeps on it until the author sets it. */
export function pointField(
  ctx: SiegeFormContext,
  key: string,
  label: string,
  read: (siege: Siege) => ModuleNode | undefined,
  write: (point: ModuleNode, note: Note) => void,
): HTMLElement {
  const { words } = ctx;
  const note = createNote();
  const control = ctx.control(
    pointControl({
      key,
      label,
      read,
      last: ctx.last,
      tip: words.pointTip,
      note,
      texts: typedTexts(ctx, 'point'),
      write: (point) => write(point, note),
      unset: () => ctx.unset(key),
      unsetMark: words.unset,
      settled: () => ctx.settle(key),
    }),
  );
  return field(label, control.element, words.units.hexes, note).element;
}

export function placeField(ctx: SiegeFormContext, name: SiegePlace): HTMLElement {
  return pointField(
    ctx,
    name,
    ctx.words.fields[name],
    (siege) => siegePlace(siege, name),
    (point, note) => ctx.commit(setSiegePlace(ctx.script(), name, point), note),
  );
}

/** A seat in running text: „2 czerwony”. */
export function seatText(ctx: SiegeFormContext, seat: number): string {
  return formatMessage(ctx.words.seatLabel, { seat, name: ctx.names.seatName(seat) ?? '' });
}

/** What a seat plays in the siege, in words. */
function roleText(ctx: SiegeFormContext, role: SiegeRole): string {
  const { roles } = ctx.words;
  if (role.role === 'stronghold') return roles.stronghold;
  return formatMessage(role.role === 'target' ? roles.target : roles.raider, { n: role.target + 1 });
}

/**
 * A select of the map's seats for `role`. A seat that plays another part says it swaps with it, and
 * picking it swaps the two seats' parts, which the field's note then says.
 */
export function seatField(ctx: SiegeFormContext, key: string, label: string, role: SiegeRole): HTMLElement {
  const { words } = ctx;
  const note = createNote();
  const control = ctx.control(
    selectControl({
      key,
      label,
      read: (siege) => String(seatOf(siege, role)),
      choices: (siege) => {
        const roles = siegeRoles(siege);
        const own = seatOf(siege, role);
        return ctx.script().seats.map(({ seat }) => {
          const other = roles.get(seat);
          const swaps = seat !== own && other !== undefined;
          return {
            id: String(seat),
            label: seatText(ctx, seat),
            ...(swaps ? { detail: formatMessage(words.swapWith, { role: roleText(ctx, other) }) } : {}),
          };
        });
      },
      write: (id) => {
        const siege = ctx.script().modules.siege;
        if (siege === undefined) return;
        const seat = Number(id);
        const old = seatOf(siege, role);
        const other = siegeRoles(siege).get(seat);
        if (!ctx.commit(setSiegeSeat(ctx.script(), role, seat), note) || other === undefined) return;
        note.say(
          formatMessage(words.swapped, {
            first: seatText(ctx, seat),
            firstRole: roleText(ctx, role),
            second: seatText(ctx, old),
            secondRole: roleText(ctx, other),
          }),
        );
      },
    }),
  );
  return field(label, control.element, null, note).element;
}

/** The title or the second line of the notice at `where`, written in the map's language; the second
 *  line waits for a title, and an emptied title says what goes with it. */
export function noticeLine(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  which: 'title' | 'detail',
  note: Note,
): Control {
  const { language, words } = ctx;
  return ctx.control(
    textControl({
      key,
      label: formatMessage(words.notice[which], { language: ctx.languageTag }),
      read: (siege) => {
        const id = siegeNotice(siege, where)?.[which];
        const record = id === undefined ? undefined : ctx.strings().texts[id];
        const text = record?.[language] ?? '';
        return { text, fallback: text === '' ? (localizedMapText(record, language) ?? '') : '' };
      },
      open: (siege) => which === 'title' || siegeNotice(siege, where) !== undefined,
      waits: words.notice.detailWaits,
      note,
      emptied: which === 'title' ? words.notice.emptied : null,
      write: (text) =>
        ctx.commit(setSiegeNotice(ctx.script(), ctx.strings(), where, which, language, text), note),
    }),
  );
}

/** A notice as two fields: `name` over its title, then its second line. */
export function noticeFields(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  name: string,
): HTMLElement[] {
  const { notice } = ctx.words;
  const tag = { language: ctx.languageTag };
  const titleNote = createNote();
  const detailNote = createNote();
  return [
    field(
      formatMessage(notice.named, { name, ...tag }),
      noticeLine(ctx, `${key}.title`, where, 'title', titleNote).element,
      null,
      titleNote,
    ).element,
    field(
      formatMessage(notice.detail, tag),
      noticeLine(ctx, `${key}.detail`, where, 'detail', detailNote).element,
      null,
      detailNote,
    ).element,
  ];
}
