import type { Group, ScriptDocument, Unit, UnitId } from '@open-northland/data/map-format';
import { holds, type ModuleNode, type NewPlace, type PlaceKind } from '@open-northland/editor/rules';
import { hexDistanceBetween } from '@open-northland/sim';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { NodeGrid } from '../../../layers/range.js';
import type { PlaceMark } from '../../../marks/layer.js';
import type { RuleMarks, RulesMap } from '../map-marks.js';
import { openNameDialog } from './name-dialog.js';

/** A plain click makes an area or a square of this many hexes; a drag sets its own (UI.md "Opened
 *  rule"). An editor design value. */
const CLICKED_SIZE = 10;
/** A click puts into a group the nearest placement of its kind this many hexes away at most. An
 *  editor design value: a building's anchor lies under its middle, a little off its roof. */
const MEMBER_REACH = 2;
const DRAGS = { point: null, area: 'range', square: 'half' } as const satisfies Record<
  PlaceKind,
  'range' | 'half' | null
>;
const WHOLE = /^\s*\d+\s*$/;
/** The ranges and half sides the editor offers, in hexes (FORMAT.md "Places"). An editor design value. */
export const RANGE_MAX = 2047;

export interface MapPickDeps {
  readonly words: EditorMessages['rules']['slots'];
  readonly map: RulesMap;
  readonly marks: RuleMarks;
  /** The map's lattice, which bounds a typed position. */
  readonly nodes: NodeGrid;
  readonly scale: () => number;
  readonly closeLabel: string;
}

/** A place where `at` is, of `size`, as its mark shows it while it is picked or typed. */
function previewOf(kind: PlaceKind, at: Tile, size: number, label: string): PlaceMark {
  return { kind, hx: at.col, hy: at.row, size: kind === 'point' ? 0 : size, label, lit: true };
}

/** The placement of the kind group `group` holds nearest node `at`, within {@link MEMBER_REACH} hexes. */
export function memberAt(units: readonly Unit[], group: Group, at: Tile): UnitId | null {
  let nearest: { readonly id: UnitId; readonly distance: number } | null = null;
  for (const unit of units) {
    if (!holds(group, unit)) continue;
    const distance = hexDistanceBetween(unit.hx, unit.hy, at.col, at.row);
    if (distance <= MEMBER_REACH && (nearest === null || distance < nearest.distance))
      nearest = { id: unit.id, distance };
  }
  return nearest?.id ?? null;
}

/**
 * „Wskaż na mapie nowy punkt”, „nowy obszar”, „nowy kwadrat” (UI.md "Opened rule"): the map arms for
 * the sentence `purpose` names; a click sets the centre and a drag the range or the half side, a plain
 * click giving {@link CLICKED_SIZE}; then a dialog names the place, its position and size typed again
 * if need be and drawn as typed. `made` makes it; `ended` follows once the dialog closed or the pick
 * was cancelled.
 */
export function pickPlace(
  deps: MapPickDeps,
  kind: PlaceKind,
  purpose: string,
  proposed: string,
  made: (place: NewPlace, name: string) => void,
  ended: () => void,
): void {
  const { words, marks } = deps;
  let naming = false;
  // The map stays armed, its pane open, while the dialog names the place and draws what is typed.
  const named = (): void => {
    deps.map.release();
    ended();
  };
  deps.map.arm({
    purpose: formatMessage(words.banners[kind], { sentence: purpose }),
    mouse: words.mice[kind],
    drag: DRAGS[kind],
    dragging: (at, size) => {
      if (!naming) marks.preview(previewOf(kind, at, Math.max(1, size), proposed));
    },
    picked: (at, size) => {
      if (naming) return;
      naming = true;
      nameNewPlace(deps, kind, at, size === 0 ? CLICKED_SIZE : size, proposed, made, named);
    },
    stays: true,
    cancelled: () => {
      marks.preview(null);
      ended();
    },
  });
}

function nameNewPlace(
  deps: MapPickDeps,
  kind: PlaceKind,
  at: Tile,
  size: number,
  proposed: string,
  made: (place: NewPlace, name: string) => void,
  ended: () => void,
): void {
  const { words, marks, nodes } = deps;
  const numbers = { x: at.col, y: at.row, size };
  const bounds = { x: nodes.width - 1, y: nodes.height - 1, size: RANGE_MAX };
  const show = (): void =>
    marks.preview(previewOf(kind, { col: numbers.x, row: numbers.y }, numbers.size, proposed));
  const field = (name: 'x' | 'y' | 'size', label: string): HTMLElement => {
    const row = element('label', 'editor-name-dialog__number');
    const caption = element('span', '');
    write(caption, label);
    const input = quietTextField(element('input', 'editor-slot-menu__input'));
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = String(numbers[name]);
    input.addEventListener('input', () => {
      if (!WHOLE.test(input.value)) return;
      numbers[name] = Math.min(bounds[name], Number(input.value));
      show();
    });
    row.append(caption, input);
    return row;
  };
  const position = element('div', 'editor-name-dialog__numbers');
  position.append(field('x', words.fields.x), field('y', words.fields.y));
  if (kind !== 'point') position.append(field('size', words.fields[kind]));
  const hint = element('p', 'editor-note');
  write(hint, words.fields.hint);
  show();
  let named = false;
  openNameDialog({
    title: words.nameTitles[kind],
    label: words.nameLabel,
    proposed,
    confirm: words.adds[kind],
    cancel: words.cancel,
    closeLabel: deps.closeLabel,
    scale: deps.scale(),
    parts: [position, hint],
    named: (name) => {
      named = true;
      marks.preview(null);
      const { x: hx, y: hy, size: typed } = numbers;
      made(
        kind === 'point'
          ? { kind, hx, hy }
          : kind === 'area'
            ? { kind, hx, hy, range: typed }
            : { kind, hx, hy, half: typed },
        name,
      );
    },
    closed: () => {
      if (!named) marks.preview(null);
      ended();
    },
  });
}

/**
 * „Wskaż na mapie” of a group (RULES.md section 4): the map stays armed until Esc, its members lit, and
 * each click puts the nearest placement of the group's kind into it; a click by none says so.
 */
export function pickMembers(
  deps: MapPickDeps,
  group: Group,
  label: string,
  script: () => ScriptDocument,
  join: (unit: UnitId) => void,
  missed: () => void,
  ended: () => void,
): void {
  const { words, marks } = deps;
  marks.lightGroup(group.id);
  deps.map.arm({
    purpose: formatMessage(words.banners.members, { group: label }),
    mouse: words.mice.members,
    drag: null,
    picked: (at) => {
      const unit = memberAt(script().units, group, at);
      if (unit === null) missed();
      else join(unit);
    },
    stays: true,
    cancelled: () => {
      marks.lightGroup(null);
      ended();
    },
  });
}

/** „Wskaż na mapie” of a form's point: the map arms for the point `label` names, and the node clicked
 *  is written at once. */
export function pickFormPoint(
  map: RulesMap,
  words: MapPickDeps['words'],
  label: string,
  write: (point: ModuleNode) => void,
): void {
  map.arm({
    purpose: formatMessage(words.banners.formPoint, { point: label }),
    mouse: words.mice.point,
    drag: null,
    picked: (at) => write({ x: at.col, y: at.row }),
    stays: false,
    cancelled: () => {},
  });
}
