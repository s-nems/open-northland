import { type Bounds, firstNode, type SlotLine, type SlotPick } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { BUILDING_TRAITS, bitOfName, nameOfBit, storedIn } from '@open-northland/map-format';
import { element, write } from '@open-northland/ui/parts/dom';
import type { PlaceMark } from '../../../marks/layer.js';
import type { SlotEditing } from '../../../rule-lines/editing.js';
import { typedValue } from '../../../rule-lines/inputs.js';
import type { SlotMenuDeps } from './menu.js';

/** A separate map's pair of numbers, as the field stores them. */
const PAIR_FIELDS = ['campaign', 'mission'] as const;

type TypedDeps = Pick<SlotMenuDeps, 'words' | 'scope' | 'reading' | 'choices' | 'marks'>;

/** How a typed value shows: as a match time, shifted to count from one, with a note of its own. */
interface TypedLook {
  readonly clock?: boolean;
  readonly shift?: number;
  /** How many of the field's units one typed unit stands for. */
  readonly step?: number;
  readonly hint?: string;
  readonly typing?: (value: number | null) => void;
}

/**
 * The range of `line` drawn as typed (a ruler round the first group's placement):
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
        : deps.scope.script.units.find((unit) => 'group' in unit && unit.group === group.id);
    const place = names.place(value);
    const at = member ?? (place === undefined ? undefined : firstNode(place));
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
  const spec = (bounds: Bounds, { clock = false, shift = 0, step = 1, hint, typing }: TypedLook = {}) => {
    const field = typedValue({
      label: target.noun,
      value: held === null ? null : held / step + shift,
      min: bounds.min / step + shift,
      max: bounds.max / step + shift,
      clock,
      words: slots.typed,
      ...(hint === undefined ? {} : { hint }),
      ...(typing === undefined ? {} : { typing }),
      done: (typed) => editing.put({ [target.field]: (typed - shift) * step }),
      leave: editing.leave,
    });
    editing.typing(field);
    return field;
  };
  switch (pick.kind) {
    case 'number':
      return spec(pick, { shift: pick.fromOne ? 1 : 0 }).element;
    case 'size': {
      const graphic = storedIn(slot.line, 'object');
      const largest = deps.choices.landscapes.find((each) => each.slug === graphic)?.largest ?? pick.max;
      return spec({ min: pick.min, max: Math.min(pick.max, largest) }).element;
    }
    case 'range': {
      const ring = (range: number | null): void => deps.marks.preview(ringOf(deps, slot, range));
      ring(held);
      return spec(pick, { hint: formatMessage(slots.rangeNote, { max: pick.max }), typing: ring }).element;
    }
    case 'time':
      return spec(pick, { clock: true, hint: slots.timeNote }).element;
    case 'countdown':
      return spec(pick, { clock: true, hint: slots.countdownNote }).element;
    case 'duration':
      return spec(pick, { clock: true, hint: slots.durationNote }).element;
    case 'limit':
      return spec(pick).element;
    case 'sight':
      return spec(pick, { hint: formatMessage(slots.sightNote, { max: pick.max }) }).element;
    case 'density':
      return spec(pick, { step: pick.step }).element;
    case 'buildingTrait': {
      // The trait is typed as its bit, which the game reads one at a time.
      const bit = typeof value === 'string' ? (bitOfName(BUILDING_TRAITS, value) ?? null) : null;
      const field = typedValue({
        label: target.noun,
        value: bit,
        min: pick.min,
        max: pick.max,
        clock: false,
        words: slots.typed,
        done: (typed) => editing.put({ [target.field]: nameOfBit(BUILDING_TRAITS, typed) }),
        leave: editing.leave,
      });
      editing.typing(field);
      return field.element;
    }
    case 'map':
      return pairPart(deps, editing, pick);
    default:
      return null;
  }
}

/** A separate map's two numbers, its campaign and its own; „Gotowe” in either takes both, and either
 *  field refusing its value refuses the pair. */
function pairPart(deps: TypedDeps, editing: SlotEditing, bounds: Bounds): HTMLElement {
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
      ...bounds,
      clock: false,
      words: slots.typed,
      done: () => take(),
      leave: editing.leave,
    });
    root.append(caption, typed.element);
    return typed;
  });
  const take = (): boolean => {
    const [campaign, mission] = fields.map((field) => field.read());
    if (campaign === undefined || mission === undefined || campaign === null || mission === null)
      return false;
    editing.put({ [target.field]: { campaign, mission } });
    return true;
  };
  editing.typing({ changed: () => fields.some((field) => field.changed()), take });
  return root;
}
