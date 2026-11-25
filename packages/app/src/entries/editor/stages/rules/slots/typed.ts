import { storedIn } from '@open-northland/data/map-format';
import type { SlotLine, SlotPick } from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import type { SlotEditing } from './editing.js';
import { typedValue } from './inputs.js';
import { RANGE_MAX } from './map-picks.js';
import type { SlotMenuDeps } from './menu.js';

/** The largest number a script field holds, and the largest mask. */
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;
/** The vertex colour table's entries a tint names (RULES.md section 4). */
const TINT_MIN = 1;
const TINT_MAX = 255;
/** A separate map's pair of numbers, as the field stores them. */
const PAIR_FIELDS = ['campaign', 'mission'] as const;

type TypedDeps = Pick<SlotMenuDeps, 'words' | 'model' | 'reading' | 'choices' | 'marks'>;

/** How a typed value shows: as a match time, shifted to count from one, with a note of its own. */
interface TypedLook {
  readonly clock?: boolean;
  readonly shift?: number;
  readonly hint?: string;
  readonly typing?: (value: number | null) => void;
}

/**
 * The range of `line` drawn as typed (RULES.md section 4: a ruler round the first group's placement):
 * round the first member placed of the first group the line names, else round its first place.
 */
function ringOf(deps: TypedDeps, line: SlotLine, range: number | null): PlaceMark | null {
  if (range === null) return null;
  const { names, context } = deps.reading;
  for (const value of Object.values(line.line)) {
    if (typeof value !== 'string') continue;
    const group = names.group(value);
    const member =
      group === undefined
        ? undefined
        : deps.model.main.script.units.find((unit) => 'group' in unit && unit.group === group.id);
    const at = member ?? names.place(value);
    if (at === undefined) continue;
    const { values } = deps.words.rules.vocabulary;
    const label = formatMessage(context.plural(range, values.hexes), { count: range });
    return { kind: 'area', hx: at.hx, hy: at.hy, size: range, label, lit: true };
  }
  return null;
}

/** The typed value of a kind that takes a number or a time, its bounds the kind's; null for a kind
 *  that takes none. A range is drawn on the map while it is typed. */
export function typedPart(deps: TypedDeps, editing: SlotEditing, pick: SlotPick): HTMLElement | null {
  const { target, slot, value } = editing;
  const slots = deps.words.rules.slots;
  const held = typeof value === 'number' ? value : null;
  const spec = (min: number, max: number, { clock = false, shift = 0, hint, typing }: TypedLook = {}) =>
    typedValue({
      label: target.noun,
      value: held === null ? null : held + shift,
      min: min + shift,
      max: max + shift,
      clock,
      words: slots.typed,
      ...(hint === undefined ? {} : { hint }),
      ...(typing === undefined ? {} : { typing }),
      done: (typed) => editing.put({ [target.field]: typed - shift }),
    }).element;
  switch (pick.kind) {
    case 'number':
      return spec(pick.min, pick.max, { shift: pick.fromOne ? 1 : 0 });
    case 'size': {
      const graphic = storedIn(slot.line, 'landscape');
      const largest = deps.choices.landscapes.find((each) => each.slug === graphic)?.largest ?? INT32_MAX;
      return spec(0, largest);
    }
    case 'range': {
      const ring = (range: number | null): void => deps.marks.preview(ringOf(deps, slot, range));
      ring(held);
      return spec(0, RANGE_MAX, { hint: formatMessage(slots.rangeNote, { max: RANGE_MAX }), typing: ring });
    }
    case 'time':
      return spec(0, INT32_MAX, { clock: true, hint: slots.timeNote });
    case 'tint':
      return spec(TINT_MIN, TINT_MAX);
    case 'animalTraits':
      return spec(0, UINT32_MAX);
    case 'sound':
      return spec(0, INT32_MAX);
    case 'map':
      return pairPart(deps, editing);
    default:
      return null;
  }
}

/** A separate map's two numbers, its campaign and its own; „Gotowe” in either takes both. */
function pairPart(deps: TypedDeps, editing: SlotEditing): HTMLElement {
  const slots = deps.words.rules.slots;
  const { value, target } = editing;
  const pair = (name: (typeof PAIR_FIELDS)[number]): unknown =>
    typeof value === 'object' && value !== null && name in value ? Reflect.get(value, name) : undefined;
  const root = element('div', 'editor-slot-menu__pair');
  const fields = PAIR_FIELDS.map((name) => {
    const caption = element('span', 'editor-slot-menu__label');
    write(caption, slots.pair[name]);
    const number = pair(name);
    const typed = typedValue({
      label: slots.pair[name],
      value: typeof number === 'number' ? number : null,
      min: 0,
      max: INT32_MAX,
      clock: false,
      words: slots.typed,
      done: () => take(),
    });
    root.append(caption, typed.element);
    return typed.input;
  });
  const take = (): void => {
    if (fields.some((input) => input.value.trim() === '')) return;
    const [campaign, mission] = fields.map((input) => Number(input.value));
    editing.put({ [target.field]: { campaign, mission } });
  };
  return root;
}
