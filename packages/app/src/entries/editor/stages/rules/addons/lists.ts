import type { Seat } from '@open-northland/data/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote, type Note } from '../../../shell/note.js';
import { type ContentChoice, repeatedNames } from './choices.js';
import { type Control, field } from './fields.js';
import type { FormContext } from './form.js';
import { seatText } from './parts.js';

// The lists of an add-on form: the seats it names, and the goods a grant or a hero holds.

/**
 * The map's seats as buttons pressed for the seats `read` lists, and after them a listed seat the map
 * lacks, as an imported add-on may name one; pressing a seat lists it or takes it out through `write`.
 */
export function seatToggles<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly read: (value: Value) => readonly Seat[];
    /** The least the list keeps, and why its last seat stays. */
    readonly least: { readonly count: number; readonly why: string };
    readonly write: (seat: Seat, on: boolean, note: Note) => void;
  },
): HTMLElement {
  const note = createNote();
  const row = element('span', 'editor-addon__chips');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', options.label);
  const shown = new Map<Seat, HTMLButtonElement>();
  let held: readonly Seat[] = [];
  const chip = (seat: Seat): HTMLButtonElement => {
    const control = button('on-button editor-addon__chip');
    control.setAttribute(KEY_ATTRIBUTE, `${options.key}.${seat}`);
    control.addEventListener('click', () => {
      const on = control.getAttribute('aria-pressed') !== 'true';
      if (!on && held.filter((listed) => listed !== seat).length < options.least.count)
        ctx.say(note, options.least.why);
      else options.write(seat, on, note);
    });
    return control;
  };
  ctx.control<Control<Value>>({
    element: row,
    show(value, enabled) {
      const listed = options.read(value);
      held = listed;
      const onMap = ctx.script().seats.map((entry) => entry.seat);
      const seats = [...onMap, ...[...new Set(listed)].filter((seat) => !onMap.includes(seat))];
      for (const [seat, control] of shown) if (!seats.includes(seat)) control.remove();
      // Appending a chip again moves it, which takes the focus from a chip just pressed.
      const order = seats.map((seat) => shown.get(seat));
      if (order.some((control, at) => control === undefined || row.children[at] !== control)) {
        for (const seat of seats) {
          const control = shown.get(seat) ?? chip(seat);
          shown.set(seat, control);
          row.append(control);
        }
      }
      for (const seat of seats) {
        const control = shown.get(seat);
        if (control === undefined) continue;
        const missing = !onMap.includes(seat);
        write(control, missing ? formatMessage(ctx.form.missingSeat, { seat }) : seatText(ctx, seat));
        setAttribute(control, 'aria-pressed', String(listed.includes(seat)));
        setAttribute(control, 'data-missing', String(missing));
        control.disabled = !enabled;
      }
      for (const seat of [...shown.keys()]) if (!seats.includes(seat)) shown.delete(seat);
    },
  });
  return field(options.label, row, null, note).element;
}

/**
 * A pick's entries for the goods of `choices` that `held` lacks, after the disabled `placeholder` it
 * shows: each by name, a name two goods share with the good's own name beside it, and with the detail
 * `detail` gives it.
 */
export function goodsToAdd<Choice extends ContentChoice>(
  choices: readonly Choice[],
  held: readonly string[],
  placeholder: string,
  detail: (choice: Choice) => string | undefined = () => undefined,
): DropdownChoice<string>[] {
  const repeated = repeatedNames(choices);
  const listed = new Set(held);
  return [
    { id: '', label: placeholder, disabled: true },
    ...choices
      .filter((choice) => !listed.has(choice.slug))
      .map((choice) => {
        const aside = detail(choice) ?? (repeated.has(choice.name) ? choice.slug : undefined);
        return { id: choice.slug, label: choice.name, ...(aside === undefined ? {} : { detail: aside }) };
      }),
  ];
}

/**
 * The goods `read` lists as tags, each with its delete button, and a pick of the goods of `choices` it
 * does not list yet. A good the content lacks shows as it is stored. The focus stays in the list when a
 * tag goes: on the tag that took its place, or on the pick.
 */
export function goodsList<Value, Refusal extends string>(
  ctx: FormContext<Value, Refusal>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly choices: readonly ContentChoice[];
    readonly read: (value: Value) => readonly string[];
    /** The least the list keeps, and why its last good stays. */
    readonly least: { readonly count: number; readonly why: string };
    readonly add: (good: string, note: Note) => void;
    readonly remove: (index: number, note: Note) => void;
    readonly note?: Note;
  },
): Control<Value> {
  const { form } = ctx;
  const note = options.note ?? createNote();
  const root = element('span', 'editor-addon__goods');
  const tags = element('span', 'editor-addon__chips');
  const nameOf = (slug: string) =>
    options.choices.find((choice) => choice.slug === slug)?.name ??
    formatMessage(form.missingName, { name: slug });
  const pick = dropdownControl<string>({
    label: `${options.label}: ${form.goods.add}`,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (good) => options.add(good, note),
  });
  pick.button.setAttribute(KEY_ATTRIBUTE, `${options.key}.add`);
  const pickField = element('span', 'on-res-field editor-addon__select editor-addon__pick');
  pickField.append(pick.root);
  root.append(tags, pickField);
  let held: readonly string[] | null = null;
  // The goods to pick fill the list when the author reaches for it, so a form of many grants holds one
  // list of goods, not one per grant.
  const fill = () => {
    pick.setEntries(goodsToAdd(options.choices, held ?? [], form.goods.add));
    pick.setActive('');
  };
  pick.button.addEventListener('pointerdown', fill);
  pick.button.addEventListener('focus', fill);
  const tag = (slug: string, index: number, enabled: boolean, last: boolean): HTMLElement => {
    const item = element('span', 'editor-addon__tag');
    const name = element('span', '');
    write(name, nameOf(slug));
    const remove = button('editor-addon__remove', GLYPH.close);
    remove.setAttribute(KEY_ATTRIBUTE, `${options.key}.${index}.delete`);
    const label = formatMessage(form.goods.remove, { name: nameOf(slug) });
    remove.setAttribute('aria-label', label);
    setTip(remove, last ? `${label}. ${options.least.why}` : label);
    setAttribute(remove, 'aria-disabled', String(last));
    setHidden(remove, !enabled);
    remove.addEventListener('click', () => {
      if (last) ctx.say(note, options.least.why);
      else options.remove(index, note);
    });
    item.append(name, remove);
    return item;
  };
  return {
    element: root,
    show(value, enabled) {
      const goods = options.read(value);
      const focused = document.activeElement;
      const lost = focused instanceof HTMLElement && tags.contains(focused) ? focused : null;
      const at = lost === null ? -1 : [...tags.querySelectorAll<HTMLElement>('button')].indexOf(lost);
      if (held !== goods) {
        const last = goods.length <= options.least.count;
        tags.replaceChildren(...goods.map((slug, index) => tag(slug, index, enabled, last)));
        held = goods;
      }
      for (const remove of tags.querySelectorAll<HTMLButtonElement>('button')) setHidden(remove, !enabled);
      if (lost !== null && !tags.contains(lost)) {
        const buttons = [...tags.querySelectorAll<HTMLButtonElement>('button')];
        (buttons[Math.min(at, buttons.length - 1)] ?? pick.button).focus({ preventScroll: true });
      }
      if (pickField.contains(document.activeElement)) fill();
      else {
        pick.setEntries(goodsToAdd([], [], form.goods.add));
        pick.setActive('');
      }
      pick.setDisabled(!enabled);
      setHidden(pickField, !enabled);
    },
  };
}
