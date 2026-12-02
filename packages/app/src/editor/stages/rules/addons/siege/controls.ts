import {
  type ModuleNotice,
  type NoticeAt,
  type Siege,
  type SiegeName,
  type SiegeNumber,
  type SiegePlace,
  type SiegeRefusal,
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
import { write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createNote, type Note } from '../../../../controls/note.js';
import type { ContentChoice } from '../../../../reading/choices.js';
import { type Control, field, numberControl, selectControl } from '../../form/fields.js';
import {
  choicesOf,
  noticeFields,
  noticeLine,
  pointField,
  rangedLabel,
  typedTexts,
} from '../../form/parts.js';
import type { SiegeFormContext } from './form.js';

// The siege form's fields, each a control of one value of the siege committed as one edit.

export function numberField(ctx: SiegeFormContext, name: SiegeNumber): HTMLElement {
  const { words } = ctx;
  const unit = siegeUnit(name);
  const clock = unit === 'seconds';
  const note = createNote();
  const control = numberControl<Siege>({
    key: name,
    label: words.fields[name],
    read: (siege) => siegeNumber(siege, name),
    bounds: (siege) => siegeBounds(siege, name),
    tip: clock ? ctx.form.timeTip : ctx.form.bounds,
    note,
    texts: typedTexts(ctx.form, clock ? 'time' : 'number'),
    clock,
    write: (value) => ctx.commit(setSiegeNumber(ctx.script(), name, value), note),
  });
  const shown = field(words.fields[name], control.element, clock ? null : ctx.form.units[unit], note);
  ctx.control({
    element: control.element,
    show(siege, enabled) {
      control.show(siege, enabled);
      // A bound that follows another field, as the refill's start and most do, shows as it moves.
      write(shown.label, rangedLabel(ctx.form, words.fields[name], siegeBounds(siege, name), clock));
    },
  });
  return shown.element;
}

export function nameField(
  ctx: SiegeFormContext,
  name: SiegeName,
  list: readonly ContentChoice[],
): HTMLElement {
  const label = ctx.words.fields[name];
  const note = createNote();
  const control = ctx.control(
    selectControl<Siege>({
      key: name,
      label,
      read: (siege) => siegeName(siege, name),
      choices: () => choicesOf(list),
      unknown: (name) => formatMessage(ctx.form.missingName, { name }),
      write: (slug) => ctx.commit(setSiegeName(ctx.script(), name, slug), note),
    }),
  );
  return field(label, control.element, null, note).element;
}

export function placeField(ctx: SiegeFormContext, name: SiegePlace): HTMLElement {
  return pointField<Siege, SiegeRefusal>(
    ctx,
    name,
    ctx.words.fields[name],
    (siege) => siegePlace(siege, name),
    (point, note) => ctx.commit(setSiegePlace(ctx.script(), name, point), note),
  );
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
    selectControl<Siege>({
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
            label: ctx.names.seatText(seat),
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
            first: ctx.names.seatText(seat),
            firstRole: roleText(ctx, role),
            second: ctx.names.seatText(old),
            secondRole: roleText(ctx, other),
          }),
        );
      },
    }),
  );
  return field(label, control.element, null, note).element;
}

/** The title or the second line of the notice at `where`. */
export function siegeNoticeLine(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  which: 'title' | 'description',
  note: Note,
): Control<Siege> {
  return noticeLine<Siege, SiegeRefusal>(
    ctx,
    key,
    (siege) => siegeNotice(siege, where),
    which,
    note,
    (text, kept) => noticeEdit(ctx, where, which, text, kept),
  );
}

/** The notice at `where` as two fields: `name` over its title, then its second line. */
export function siegeNoticeFields(
  ctx: SiegeFormContext,
  key: string,
  where: NoticeAt,
  name: string,
): HTMLElement[] {
  return noticeFields<Siege, SiegeRefusal>(
    ctx,
    key,
    name,
    (siege) => siegeNotice(siege, where),
    (which, text, kept) => noticeEdit(ctx, where, which, text, kept),
  );
}

function noticeEdit(
  ctx: SiegeFormContext,
  where: NoticeAt,
  which: 'title' | 'description',
  text: string,
  kept: ModuleNotice | undefined,
) {
  return setSiegeNotice(ctx.script(), ctx.strings(), where, which, ctx.language, text, kept);
}
