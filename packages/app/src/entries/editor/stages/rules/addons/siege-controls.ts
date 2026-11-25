import {
  type NoticeAt,
  type Siege,
  type SiegeName,
  type SiegeNumber,
  type SiegePlace,
  type SiegeRole,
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
import { element } from '../../../../../hud/dom/parts/dom.js';
import type { DropdownChoice } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { ContentChoice } from './choices.js';
import { type Control, field, numberControl, pointControl, selectControl, textControl } from './fields.js';
import type { SiegeFormContext } from './siege-form.js';

// The siege form's fields, each a control of one value of the siege committed as one edit.

export function grid(...fields: HTMLElement[]): HTMLElement {
  const root = element('div', 'editor-addon__grid');
  root.append(...fields);
  return root;
}

const UNITLESS = null;

export function numberField(ctx: SiegeFormContext, name: SiegeNumber, status: HTMLElement): HTMLElement {
  const { words } = ctx;
  const unit = siegeUnit(name);
  const clock = unit === 'seconds';
  const control = ctx.control(
    numberControl({
      key: name,
      label: words.fields[name],
      read: (siege) => siegeNumber(siege, name),
      bounds: (siege) => siegeBounds(siege, name),
      tip: clock ? words.timeTip : words.bounds,
      clock,
      write: (value) => ctx.commit(setSiegeNumber(ctx.script(), name, value), status),
    }),
  );
  return field(words.fields[name], control.element, clock ? UNITLESS : words.units[unit]);
}

export const choicesOf = (list: readonly ContentChoice[]): DropdownChoice<string>[] =>
  list.map((choice) => ({ id: choice.slug, label: choice.name }));

export function nameField(
  ctx: SiegeFormContext,
  name: SiegeName,
  list: readonly ContentChoice[],
  status: HTMLElement,
): HTMLElement {
  const label = ctx.words.fields[name];
  const control = ctx.control(
    selectControl({
      key: name,
      label,
      read: (siege) => siegeName(siege, name),
      choices: () => choicesOf(list),
      write: (slug) => ctx.commit(setSiegeName(ctx.script(), name, slug), status),
    }),
  );
  return field(label, control.element);
}

export function placeField(ctx: SiegeFormContext, name: SiegePlace, status: HTMLElement): HTMLElement {
  const { words } = ctx;
  const control = ctx.control(
    pointControl({
      key: name,
      label: words.fields[name],
      read: (siege) => siegePlace(siege, name),
      last: ctx.last,
      tip: words.pointTip,
      write: (point) => ctx.commit(setSiegePlace(ctx.script(), name, point), status),
    }),
  );
  return field(words.fields[name], control.element, words.units.hexes);
}

/** What a seat plays in the siege, in words. */
function roleText(ctx: SiegeFormContext, role: SiegeRole | undefined): string | undefined {
  const { roles } = ctx.words;
  if (role === undefined) return undefined;
  if (role.role === 'stronghold') return roles.stronghold;
  return formatMessage(role.role === 'target' ? roles.target : roles.raider, { n: role.target + 1 });
}

/** A select of the map's seats for `role`, each with the part it plays; a seat that plays another part
 *  swaps parts with the role's seat. */
export function seatControl(
  ctx: SiegeFormContext,
  key: string,
  label: string,
  role: SiegeRole,
  status: HTMLElement,
) {
  const seat = (siege: Siege): number | undefined => {
    if (role.role === 'stronghold') return siege.stronghold.seat;
    const target = siege.attacks.targets[role.target];
    return role.role === 'target' ? target?.seat : target?.raider;
  };
  return ctx.control(
    selectControl({
      key,
      label,
      read: (siege) => {
        const number = seat(siege);
        return number === undefined ? undefined : String(number);
      },
      choices: (siege) => {
        const roles = siegeRoles(siege);
        return ctx.script().seats.map(({ seat: number }) => {
          const detail = roleText(ctx, roles.get(number));
          return {
            id: String(number),
            label: formatMessage(ctx.words.seatLabel, {
              seat: number,
              name: ctx.names.seatName(number) ?? '',
            }),
            ...(detail === undefined ? {} : { detail }),
          };
        });
      },
      write: (id) => ctx.commit(setSiegeSeat(ctx.script(), role, Number(id)), status),
    }),
  );
}

/** The title or the second line of the notice at `where`, written in the map's language; the second
 *  line waits for a title. */
export function noticeLine(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  which: 'title' | 'detail',
  status: HTMLElement,
): Control {
  const { language } = ctx;
  return ctx.control(
    textControl({
      key: `${key}.${which}`,
      label: formatMessage(ctx.words.notice[which], { language: ctx.languageTag }),
      read: (siege) => {
        const id = siegeNotice(siege, where)?.[which];
        const record = id === undefined ? undefined : ctx.strings().texts[id];
        const text = record?.[language] ?? '';
        return { text, fallback: text === '' ? (localizedMapText(record, language) ?? '') : '' };
      },
      open: (siege) => which === 'title' || siegeNotice(siege, where) !== undefined,
      waits: ctx.words.notice.detailWaits,
      write: (text) =>
        ctx.commit(setSiegeNotice(ctx.script(), ctx.strings(), where, which, language, text), status),
    }),
  );
}

/** A notice as two fields: `name` over its title, then its second line. */
export function noticeFields(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  name: string,
  status: HTMLElement,
): HTMLElement[] {
  const { notice } = ctx.words;
  const tag = { language: ctx.languageTag };
  return [
    field(
      formatMessage(notice.named, { name, ...tag }),
      noticeLine(ctx, key, where, 'title', status).element,
    ),
    field(formatMessage(notice.detail, tag), noticeLine(ctx, key, where, 'detail', status).element),
  ];
}
