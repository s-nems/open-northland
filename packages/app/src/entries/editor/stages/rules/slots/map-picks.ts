import type { Group, ScriptDocument, Unit, UnitId } from '@open-northland/data/map-format';
import {
  holds,
  joinGroup,
  leaveGroup,
  type ModuleNode,
  type NewPlace,
  type PlaceKind,
  RANGE_MAX,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import { hexDistanceBetween } from '@open-northland/sim';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { NodeGrid } from '../../../layers/range.js';
import type { PlaceMark } from '../../../marks/layer.js';
import type { GuardedMap, RuleMarks, RulesMap } from '../map-marks.js';
import { openNameDialog } from './name-dialog.js';

/** A plain click makes an area or a square of this many hexes; a drag sets its own (UI.md "Opened
 *  rule"). An editor design value. */
const CLICKED_SIZE = 10;
/** A click puts into a group the nearest placement of its kind this many hexes away at most. An
 *  editor design value: a building's anchor lies under its middle, a little off its roof. */
const MEMBER_REACH = 2;
export const DRAGS = { point: null, area: 'range', square: 'half' } as const satisfies Record<
  PlaceKind,
  'range' | 'half' | null
>;
/** A new area or square covers at least the hexes round its centre: at 0 an area of `ExploreArea`
 *  reveals the whole map. An editor design value. */
export const MIN_SIZE = 1;

export interface MapPickDeps {
  readonly words: EditorMessages['rules']['slots'];
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The map's lattice, which bounds a typed position. */
  readonly nodes: NodeGrid;
  readonly scale: () => number;
  readonly closeLabel: string;
  /** Whether a place of `kind` has the name already. */
  readonly taken: (kind: PlaceKind, name: string) => boolean;
  /** The dialog a pick opened, or null once it closed. */
  readonly dialog: (open: { close(): void } | null) => void;
}

/** A place where `at` is, of `size`, as its mark shows it while it is picked or typed. */
export function previewOf(kind: PlaceKind, at: Tile, size: number, label: string): PlaceMark {
  return { kind, hx: at.col, hy: at.row, size: kind === 'point' ? 0 : size, label, lit: true };
}

/** The placement `takes` takes nearest node `at`, within {@link MEMBER_REACH} hexes. */
export function unitAt(units: readonly Unit[], takes: (unit: Unit) => boolean, at: Tile): UnitId | null {
  let nearest: { readonly id: UnitId; readonly distance: number } | null = null;
  for (const unit of units) {
    if (!takes(unit)) continue;
    const distance = hexDistanceBetween(unit.hx, unit.hy, at.col, at.row);
    if (distance <= MEMBER_REACH && (nearest === null || distance < nearest.distance))
      nearest = { id: unit.id, distance };
  }
  return nearest?.id ?? null;
}

/** The placement of the kind group `group` holds nearest node `at`, within {@link MEMBER_REACH} hexes. */
export function memberAt(units: readonly Unit[], group: Group, at: Tile): UnitId | null {
  return unitAt(units, (unit) => holds(group, unit), at);
}

/**
 * „Wskaż na mapie nowy punkt”, „nowy obszar”, „nowy kwadrat” (UI.md "Opened rule"): the map arms with
 * the banner `texts` gives; a click sets the centre and a drag the range or the half side,
 * a plain click giving {@link CLICKED_SIZE}, as Enter on the banner does at the middle of the view; then a
 * dialog names the place, its position and size typed again if need be and drawn as typed. The map stays armed while the dialog is open, and Esc there goes
 * back to the armed map. `made` makes the place; `ended` follows once the pick ended either way.
 */
export function pickPlace(
  deps: MapPickDeps,
  kind: PlaceKind,
  texts: PlaceTexts,
  made: (place: NewPlace, name: string) => void,
  ended: () => void,
  keepsPane = false,
): void {
  const { words, marks } = deps;
  let naming = false;
  const name = (at: Tile, size: number): void => {
    if (naming) return;
    naming = true;
    nameNewPlace(deps, kind, at, size === 0 ? CLICKED_SIZE : Math.max(MIN_SIZE, size), texts.proposed, {
      named: (place, label) => {
        // The pick is done before the place is made, which changes the script it was armed for.
        deps.map.release();
        made(place, label);
        ended();
      },
      left: () => {
        naming = false;
        marks.preview(null);
      },
    });
  };
  deps.map.arm({
    purpose: texts.purpose,
    detail: texts.detail,
    mouse: words.mice[kind],
    drag: DRAGS[kind],
    dragging: (at, size) => {
      if (!naming) marks.preview(previewOf(kind, at, Math.max(MIN_SIZE, size), texts.proposed));
    },
    dropped: () => {
      if (!naming) marks.preview(null);
    },
    picked: name,
    // Enter on the banner names a place at the middle of the view, its numbers typed in the dialog.
    enter: (at) => name(at, 0),
    keepsPane,
    stays: true,
    cancelled: () => {
      marks.preview(null);
      ended();
    },
  });
}

/** What a place pick says: the banner's words and tooltip, and the name it proposes. */
export interface PlaceTexts {
  readonly purpose: string;
  readonly detail: string;
  readonly proposed: string;
}

function nameNewPlace(
  deps: MapPickDeps,
  kind: PlaceKind,
  at: Tile,
  size: number,
  proposed: string,
  outcome: { named(place: NewPlace, name: string): void; left(): void },
): void {
  const { words, marks, nodes } = deps;
  const numbers = { x: at.col, y: at.row, size };
  const show = (): void =>
    marks.preview(previewOf(kind, { col: numbers.x, row: numbers.y }, numbers.size, proposed));
  const field = (name: 'x' | 'y' | 'size', label: string, max: number, min = 0) => ({
    label,
    value: numbers[name],
    bounds: { min, max, clock: false },
    changed: (value: number) => {
      numbers[name] = value;
      show();
    },
  });
  const fields = [field('x', words.fields.x, nodes.width - 1), field('y', words.fields.y, nodes.height - 1)];
  if (kind !== 'point') fields.push(field('size', words.fields[kind], RANGE_MAX, MIN_SIZE));
  show();
  let named = false;
  const dialog = openNameDialog({
    title: words.nameTitles[kind],
    label: words.nameLabel,
    proposed,
    confirm: words.adds[kind],
    cancel: words.cancel,
    closeLabel: deps.closeLabel,
    scale: deps.scale(),
    numbers: fields,
    hint: words.fields.hint,
    taken: (name) => deps.taken(kind, name),
    words: { ...words.typed, taken: words.taken },
    named: (name) => {
      named = true;
      marks.preview(null);
      const { x: hx, y: hy, size: typed } = numbers;
      outcome.named(
        kind === 'point'
          ? { kind, hx, hy }
          : kind === 'area'
            ? { kind, hx, hy, range: typed }
            : { kind, hx, hy, half: typed },
        name,
      );
    },
    closed: () => {
      deps.dialog(null);
      if (!named) outcome.left();
    },
  });
  deps.dialog(dialog);
}

/** What a member pick reads and writes beside the map. */
export interface MemberPickDeps {
  readonly script: () => ScriptDocument;
  /** Commit an edit of the script as one undo step. */
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** A group as running text names it: „„Bjarni””. */
  readonly quoted: (group: Group) => string;
  readonly ended: () => void;
  /** The map pane stays open after the pick, as the author picks from a list beside it. */
  readonly keepsPane?: boolean;
}

/**
 * „Wskaż na mapie” of a group (RULES.md section 4): the map stays armed until „Zakończ” or Esc, its
 * members lit; a click puts the nearest placement of the group's kind into it, saying so and which
 * group it came from, or takes it out again when it is a member already. Each click is one undo step;
 * the pick goes on through undo and redo of its own clicks and ends on any other change of the script.
 */
export function pickMembers(
  deps: Pick<MapPickDeps, 'words' | 'map' | 'marks'>,
  group: Group,
  members: MemberPickDeps,
): void {
  const { words, marks, map } = deps;
  const label = members.quoted(group);
  /** The scripts this pick has stood on, the one it was armed on first. */
  const session = new Set<ScriptDocument>([members.script()]);
  const commit = (edit: ScriptEdit): void => {
    map.own(() => members.commit(edit));
    session.add(members.script());
  };
  marks.lightGroup(group.id);
  map.arm({
    purpose: formatMessage(words.banners.members[group.kind], { group: label }),
    mouse: words.mice.members,
    end: words.endPick,
    drag: null,
    picked: (at) => {
      const script = members.script();
      const unit = memberAt(script.units, group, at);
      const placed = unit === null ? undefined : script.units.find((each) => each.id === unit);
      if (unit === null || placed === undefined) {
        members.toast(words.noMember);
        return;
      }
      const from = 'group' in placed ? placed.group : undefined;
      if (from === group.id) {
        commit(leaveGroup(script, unit));
        members.toast(formatMessage(words.removedFrom, { group: label }));
        return;
      }
      commit(joinGroup(script, unit, group.id));
      const left = from === undefined ? undefined : script.groups.find((each) => each.id === from);
      members.toast(
        left === undefined
          ? formatMessage(words.addedTo, { group: label })
          : formatMessage(words.movedFrom, { group: members.quoted(left) }),
      );
    },
    stays: true,
    continuous: true,
    keeps: () => session.has(members.script()),
    ...(members.keepsPane === true ? { keepsPane: true } : {}),
    cancelled: () => {
      marks.lightGroup(null);
      members.ended();
    },
  });
}

/** „Wskaż na mapie” of a form's point: the map arms for the point `label` names, the node clicked is
 *  written at once, and `back` gives the keyboard back to the button either way. */
export function pickFormPoint(
  map: RulesMap,
  words: MapPickDeps['words'],
  label: string,
  write: (point: ModuleNode) => void,
  back: () => void,
): void {
  map.arm({
    purpose: formatMessage(words.banners.formPoint, { point: label }),
    mouse: words.mice.point,
    drag: null,
    picked: (at) => {
      write({ x: at.col, y: at.row });
      back();
    },
    stays: false,
    cancelled: back,
  });
}
