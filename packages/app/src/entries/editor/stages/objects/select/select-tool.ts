import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, NO_OBJECT } from '@open-northland/editor/model';
import {
  type CategoryFilter,
  type CopiedObjects,
  commitSetEdit,
  copyFits,
  copyObjects,
  type ErasedObjects,
  eraseObjects,
  heldObjects,
  type LandscapeKind,
  type LatticeNode,
  MOST_SELECTED,
  NO_OBJECTS,
  type ObjectSet,
  placeOfNode,
  planSetEdit,
  type SetChecks,
  type SetEdit,
  type SetRefusal,
  type SetRequest,
  type StepShift,
  seatedOn,
  setSize,
  shiftBetween,
  wallRun,
} from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import { joinedRange, type NodeRange } from '../../../layers/range.js';
import type { WorldBox } from '../../../marks/hexagon.js';
import { mapNameOf, shownMapText } from '../../../shell/map-text.js';
import type { ToolHint } from '../../../shell/mouse-line.js';
import { createSelectInput, type SelectPointer } from '../../../shell/select-input.js';
import { leftOutText } from '../../../units/left-out.js';
import { askAboutGroups } from '../group-question.js';
import type { ObjectsMap, WorldPoint } from '../map.js';
import type { ObjectClipboard } from './clipboard.js';
import { holdsThing, joined, onlyThing, type Thing, thingAt, thingSet, thingsIn, toggled } from './hit.js';
import { type ShiftRows, shiftRows } from './shift-rows.js';

/** The keys the mouse line names for „Zaznacz”, as the keyboard prints them. */
const ESC_KEY = 'Esc';
const DELETE_KEY = 'Delete';
const SHIFT_KEY = 'Shift';
const COPY_KEYS = 'Ctrl + C';
const PASTE_KEYS = 'Ctrl + V';
/** How long the pointer rests on a node before a paste or a drop there is planned, so that a pointer
 *  crossing the map plans nothing and a spot that refuses says why before the click. */
const REST_BEFORE_PLAN_MS = 150;
/** The node lanes of a landscape object: its kind, level and owner. */
/** A box of the whole world, which every node's place lies in. */
const EVERYWHERE: WorldBox = {
  minX: Number.NEGATIVE_INFINITY,
  maxX: Number.POSITIVE_INFINITY,
  minY: Number.NEGATIVE_INFINITY,
  maxY: Number.POSITIVE_INFINITY,
};

const OBJECT_LANES: ReadonlySet<string> = new Set(['objectType', 'objectLevel', 'objectOwner']);

export interface SelectToolDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly map: ObjectsMap;
  readonly clipboard: ObjectClipboard;
  /** Every landscape kind of the content by name, which the filter reads the category of. */
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** What a paste or a move reads of the content and the world. */
  readonly checks: SetChecks;
  /** What a rectangle takes. */
  readonly filter: () => CategoryFilter;
  /** Whether the stage is open with „Zaznacz” chosen and nothing else holds the keys. */
  readonly selects: () => boolean;
  /** Why a set edit changes nothing, in words. */
  readonly refusalText: (refusal: SetRefusal) => string;
  /** The name of the one unit of a removal, for its step. */
  readonly unitName: (id: string) => string | null;
  readonly toast: (text: string) => void;
  /** Whether a building of `house` at `level` is a headquarters, which a removal asks about. */
  readonly isHeadquarters: HeadquartersTest;
  /** A question closed: the keyboard goes back to the panel. */
  readonly keyboardBack: () => void;
  /** The selection, the clipboard or the paste changed: the panel follows. */
  readonly changed: () => void;
}

/** „Zaznacz” on the map: what is selected, the clipboard and the paste. */
export interface SelectTool {
  /** What is selected, as the map holds it now. */
  selected(): ObjectSet;
  /** Select `set` from now on. */
  select(set: ObjectSet): void;
  /** Whether a paste follows the pointer. */
  pasting(): boolean;
  /** „Kopiuj”: the selection into the clipboard; false after saying why it holds none. */
  copy(): boolean;
  /** „Wklej”: the clipboard's ghost follows the pointer, a click pastes; says why not without one. */
  paste(): void;
  /** „Usuń”: take the selection off the map, asking first where that loses more than the objects. */
  remove(): void;
  /** „Odznacz”. */
  deselect(): void;
  /** Ctrl + A: every thing of the map „Zaznaczaj” takes, or why not where they are too many. */
  selectAll(): void;
  /** The box of nodes the selection stands on, null for none. */
  box(): NodeRange | null;
  /** The node `thing` stands on, null for one the map no longer holds. */
  nodeOfThing(thing: Thing): LatticeNode | null;
  /** Move `thing` to node `to`, as its typed position asks; why not in words, or null once it moved or
   *  a question asks first, which says why itself. */
  moveTo(thing: Thing, to: LatticeNode): string | null;
  /** The stage opened or closed, or the tool was chosen or put away: the map follows. */
  refresh(): void;
  dispose(): void;
}

/**
 * „Zaznacz”: a click selects the thing under the pointer, Shift +
 * click adds it or takes it out, and a drag from elsewhere selects the rectangle it covers of the kind
 * „Zaznaczaj” names; a drag of a selected thing moves the selection, which lands on the click of the
 * release. „Wklej” has the clipboard's ghost follow the pointer and pastes on each click until Esc. Esc
 * and the right button end a paste, then a drag, then let the selection go. A move, a paste and a removal
 * are one undo step each; one refused says why under the pointer and changes nothing. A double click on
 * a wall or gate selects the whole run it stands in. The selection follows its things through every edit
 * and drops what the map no longer holds.
 */
export function createSelectTool(deps: SelectToolDeps): SelectTool {
  const { model, scope, map } = deps;
  const words = deps.words.objects;
  const own = words.select;
  /** The words a region's paste says of what stays behind, which a paste of objects says alike. */
  const region = deps.words.terrain.region;
  let selection: ObjectSet = NO_OBJECTS;
  let mode: 'select' | 'paste' = 'select';
  /** The node a press took hold of the selection on, while its drag lasts, and the shifts from it of the
   *  things it carries. */
  let grabbed: Tile | null = null;
  let carried: ShiftRows | null = null;
  /** Whether the press of the drag held Shift: its rectangle adds to the selection. */
  let adding = false;
  /** The world point the press of the drag landed on, its rectangle's first corner. */
  let pressedAt: WorldPoint | null = null;
  let hovered: Tile | null = null;
  /** The refusal of the last drop and the node it was refused on; it goes when the pointer moves on. */
  let refused: { readonly at: Tile; readonly text: string } | null = null;
  /** The last plan of a drop, which a click on its node takes while the map and the request stand. */
  let planned: {
    readonly at: Tile;
    readonly generation: number;
    readonly request: SetRequest;
    readonly edit: SetEdit | string;
  } | null = null;
  let resting: number | null = null;
  let asking = false;
  let shown = false;
  const nodeWidth = () => scope.terrain.width * HALF_CELLS_PER_CELL;
  const active = (): boolean => deps.selects() && !asking;

  const hint = (inputs: ToolHint['inputs'], does: string): ToolHint => ({ inputs, does });
  /** Whether the selection is one wall or gate, whose run a double click on it selects. */
  const oneWall = (): boolean => {
    const thing = onlyThing(selection);
    if (thing?.kind !== 'landscape') return false;
    const { names, lanes } = scope.terrain;
    return deps.kinds.get(names.objects[lanes.objectType[thing.node] ?? NO_OBJECT] ?? '')?.ownable === true;
  };
  const back = [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }] as const;
  /** What the mouse and the keys do now, and the rings and the ghost. */
  const draw = (): void => {
    if (!shown) return;
    const ghost = ghostNodes();
    const reason =
      refused !== null && hovered !== null && sameNode(refused.at, hovered) ? refused.text : null;
    const offMap = mode === 'paste' && ghost === null && hovered !== null;
    const why = reason ?? (offMap ? words.select.refusals.offMap : null);
    if (active()) {
      const left =
        why !== null
          ? formatMessage(words.mouse.refused, { reason: why })
          : mode === 'paste'
            ? words.mouse.pastes
            : grabbed !== null
              ? words.mouse.movesSelection
              : words.mouse.selects;
      const any = setSize(selection) > 0;
      map.setMouse({
        left,
        // A drag of the selection holds the button, so no click hint applies until its release.
        keys:
          mode === 'paste'
            ? [hint(back, words.mouse.endsPaste)]
            : grabbed !== null
              ? []
              : [
                  hint([{ key: SHIFT_KEY }, { joint: '+' }, { mouse: 'left' }], words.mouse.adds),
                  ...(oneWall() ? [hint([{ mouse: 'left' }], words.mouse.selectsRun)] : []),
                  ...(any
                    ? [
                        hint(back, words.mouse.deselects),
                        hint([{ key: DELETE_KEY }], words.mouse.removes),
                        hint([{ key: COPY_KEYS }], words.mouse.copies),
                      ]
                    : []),
                  ...(deps.clipboard.held === null ? [] : [hint([{ key: PASTE_KEYS }], words.mouse.pastes)]),
                ],
      });
    }
    if (drawnRings !== rings) map.marks.selected(rings);
    drawnRings = rings;
    // A refused drop says why at the pointer until it moves on.
    if (hovered === null || (mode !== 'paste' && grabbed === null && reason === null)) {
      map.ghost(null);
      return;
    }
    map.ghost({
      sprite: null,
      hx: hovered.col,
      hy: hovered.row,
      others: ghost ?? [],
      ring: null,
      amount: null,
      refusal: why,
      note:
        why === null
          ? (mode === 'paste' ? [own.ghostPaste, ...lackingText()] : [own.ghostMove]).join(region.ghostJoint)
          : null,
    });
  };
  /** Why a selection of `count` things is not taken. */
  const tooManyText = (count: number): string =>
    formatMessage(pluralForm(count, own.tooMany, bcp47Tag()), { count, most: MOST_SELECTED });
  const sameNode = (a: Tile, b: Tile): boolean => a.col === b.col && a.row === b.row;
  /** What a paste of each copy leaves out on this map, by the list of seats it was counted for. */
  const lackingSeen = new WeakMap<
    CopiedObjects,
    { readonly seats: MapScopeModel['script']['seats']; readonly seatless: number; readonly unowned: number }
  >();
  /** What a paste of the clipboard leaves out on this map, as the region's ghost says it before the
   *  click: the units of a seat the map lacks and the owner of such a seat's walls and gates. Counted once
   *  per copy and list of seats, never per move of the pointer. */
  const lackingText = (): string[] => {
    const copied = deps.clipboard.held?.copied;
    if (copied === undefined) return [];
    const { seats: listed } = scope.script;
    let known = lackingSeen.get(copied);
    if (known?.seats !== listed) {
      const seats = new Set(listed.map((entry) => entry.seat));
      known = {
        seats: listed,
        seatless: copied.units.filter(({ thing }) => !seatedOn(seats, thing.seat)).length,
        unowned: copied.landscape.filter(({ thing }) => thing.owner !== null && !seats.has(thing.owner))
          .length,
      };
      lackingSeen.set(copied, known);
    }
    const { seatless, unowned } = known;
    const tag = bcp47Tag();
    return [
      ...(seatless === 0
        ? []
        : [formatMessage(pluralForm(seatless, region.ghostSeatless, tag), { count: seatless })]),
      ...(unowned === 0
        ? []
        : [formatMessage(pluralForm(unowned, region.ghostUnowned, tag), { count: unowned })]),
    ];
  };

  /** The nodes the things of `set` stand on. */
  const nodesOf = (set: ObjectSet): ReadonlySet<number> => {
    const nodes = new Set([...set.nodes, ...set.shoals]);
    if (set.units.size > 0)
      for (const unit of scope.script.units)
        if (set.units.has(unit.id)) nodes.add(unit.hy * nodeWidth() + unit.hx);
    return nodes;
  };
  const selectedNodes = (): ReadonlySet<number> => nodesOf(selection);
  /** The nodes the selection's rings stand on, read again only when the selection or the map changes,
   *  never on a move of the pointer, and those the marks were last given. */
  let rings: ReadonlySet<number> | null = null;
  let drawnRings: ReadonlySet<number> | null = null;
  const ringAgain = (): void => {
    const { nodes, shoals, units } = selection;
    rings = setSize(selection) === 0 ? null : shoals.size + units.size === 0 ? nodes : selectedNodes();
  };
  function nodeOfThing(thing: Thing): LatticeNode | null {
    const [node] = nodesOf(thingSet(thing));
    const width = nodeWidth();
    return node === undefined ? null : { hx: node % width, hy: Math.floor(node / width) };
  }
  /** The rows of each copy's shifts, made once a copy. */
  const copyRows = new WeakMap<CopiedObjects, ShiftRows>();
  const rowsOf = (copied: CopiedObjects): ShiftRows => {
    let rows = copyRows.get(copied);
    if (rows === undefined) {
      rows = shiftRows([...copied.landscape, ...copied.shoals, ...copied.units]);
      copyRows.set(copied, rows);
    }
    return rows;
  };
  /** The nodes the copy or the dragged selection the pointer carries lands its things on, those the view
   *  shows; null where a paste would leave the map. Its cost is the rows the view shows and the things
   *  on them, never the whole copy. */
  const ghostNodes = (): LatticeNode[] | null => {
    if (hovered === null) return [];
    const place = placeOfNode(hovered.col, hovered.row);
    const { terrain } = scope;
    const copied = deps.clipboard.held?.copied ?? null;
    const view = map.shownNodes();
    if (mode === 'paste' && copied !== null) {
      if (!copyFits(copied, { hx: hovered.col, hy: hovered.row }, terrain.width, terrain.height)) return null;
      return view === null ? [] : rowsOf(copied).within(place, view);
    }
    if (grabbed === null || view === null) return [];
    carried ??= carriedRows(grabbed);
    return carried.within(place, view);
  };
  /** The shifts of the selection's things from node `from`, kept by row once a drag moves. */
  const carriedRows = (from: Tile): ShiftRows => {
    const width = nodeWidth();
    const shifts: StepShift[] = [];
    for (const node of selectedNodes())
      shifts.push(
        shiftBetween({ hx: from.col, hy: from.row }, { hx: node % width, hy: Math.floor(node / width) }),
      );
    return shiftRows(shifts);
  };

  const setSelection = (next: ObjectSet): void => {
    selection = next;
    refused = null;
    ringAgain();
    deps.changed();
    draw();
  };
  // Only a change that can touch what is selected reads the selection again: a stroke of another tool
  // over the map costs it nothing while no object of the kind it writes is selected. A change of the
  // script reaches a selected chest too, whose properties list the rules that wait for it.
  const stopListening = model.listen((change) => {
    if (change.subMap !== scope.subMap) return;
    const touches =
      (change.kind === 'document' &&
        change.document === 'script' &&
        selection.units.size + selection.nodes.size > 0) ||
      // A person's properties show his name, a text of the texts document.
      (change.kind === 'document' && change.document === 'texts' && selection.units.size > 0) ||
      (change.kind === 'fish' && selection.shoals.size > 0) ||
      (change.kind === 'nodes' && OBJECT_LANES.has(change.lane) && selection.nodes.size > 0) ||
      change.kind === 'terrain';
    if (!touches) return;
    const held = heldObjects(scope, selection);
    if (held !== selection) selection = held;
    ringAgain();
    deps.changed();
    draw();
  });

  /** `request` planned from the map as it stands, or why it changes nothing, in words. */
  const plan = (request: SetRequest): SetEdit | string => {
    const edit = planSetEdit(model, scope.subMap, request, deps.checks);
    return 'script' in edit ? edit : deps.refusalText(edit);
  };
  /** `request` planned for a drop on `at`, the plan of the pointer's rest there while it still holds. */
  const planFor = (at: Tile, request: SetRequest): SetEdit | string => {
    const known = planned;
    const same =
      known !== null &&
      sameNode(known.at, at) &&
      known.generation === model.generation &&
      (known.request.kind === 'paste'
        ? request.kind === 'paste' && request.copied === known.request.copied
        : request.kind === 'move' &&
          request.set === known.request.set &&
          request.by.du === known.request.by.du &&
          request.by.dv === known.request.by.dv);
    if (same) return known.edit;
    const edit = plan(request);
    planned = { at, generation: model.generation, request, edit };
    return edit;
  };
  /** What a drop on `at` asks: the clipboard's paste there or the move of the dragged selection; null for
   *  neither, and for a drop where the drag began. */
  const requestAt = (at: Tile): SetRequest | null => {
    if (mode === 'paste') {
      const copied = deps.clipboard.held?.copied;
      return copied === undefined ? null : { kind: 'paste', copied, at: { hx: at.col, hy: at.row } };
    }
    if (grabbed === null) return null;
    const by = shiftBetween({ hx: grabbed.col, hy: grabbed.row }, { hx: at.col, hy: at.row });
    return by.du === 0 && by.dv === 0 ? null : { kind: 'move', set: selection, by };
  };
  /** Plans a drop on `at` once the pointer rests there, and says at the pointer why it refuses. */
  const restOn = (at: Tile | null): void => {
    if (resting !== null) window.clearTimeout(resting);
    resting = null;
    if (at === null || requestAt(at) === null) return;
    resting = window.setTimeout(() => {
      resting = null;
      const request = hovered !== null && sameNode(hovered, at) ? requestAt(at) : null;
      if (request === null) return;
      const edit = planFor(at, request);
      if (typeof edit !== 'string') return;
      refused = { at, text: edit };
      draw();
    }, REST_BEFORE_PLAN_MS);
  };
  /** `request` planned, or null after saying why not under the pointer on `at`. */
  const planAt = (request: SetRequest, at: Tile): SetEdit | null => {
    const edit = planFor(at, request);
    if (typeof edit !== 'string') return edit;
    hovered = at;
    refused = { at, text: edit };
    draw();
    return null;
  };
  const commit = (edit: SetEdit): void => {
    commitSetEdit(model, deps.history, edit);
    map.units.hold(edit.placed);
    const left = leftOutText(own, edit.left, deps.words.shell);
    if (left !== '') deps.toast(left);
    setSelection(edit.landed);
  };
  /** Moves `set` by `by` as `edit` plans it, asking first where a rule's group holds a unit of it; the
   *  question's answer plans the move again from the map as it stands then, and says why where it
   *  refuses now. */
  const moveAsking = (set: ObjectSet, by: StepShift, edit: SetEdit, refuse: (text: string) => void): void => {
    asking = true;
    askAboutGroups({
      words: deps.words,
      scope,
      objects: set,
      count: setSize(set),
      action: 'move',
      isHeadquarters: deps.isHeadquarters,
      scale: map.scale(),
      confirmed(chosen) {
        const fresh =
          chosen === set && model.generation === edit.generation
            ? edit
            : plan({ kind: 'move', set: chosen, by });
        if (typeof fresh === 'string') refuse(fresh);
        else commit(fresh);
      },
      closed() {
        asking = false;
        deps.keyboardBack();
        draw();
      },
    });
  };
  /** Moves the selection by the drag from `from` to `to`. */
  const move = (from: Tile, to: Tile): void => {
    const by = shiftBetween({ hx: from.col, hy: from.row }, { hx: to.col, hy: to.row });
    if (by.du === 0 && by.dv === 0) return;
    const set = selection;
    const edit = planAt({ kind: 'move', set, by }, to);
    if (edit === null) return;
    moveAsking(set, by, edit, (text) => {
      refused = { at: to, text };
      draw();
    });
  };
  const pasteAt = (at: Tile): void => {
    const copied = deps.clipboard.held?.copied ?? null;
    if (copied === null) return;
    const edit = planAt({ kind: 'paste', copied, at: { hx: at.col, hy: at.row } }, at);
    if (edit !== null) commit(edit);
  };

  const input = createSelectInput({
    canvas: map.canvas,
    nodeAt: (x, y) => map.nodeAt(x, y),
    spaceGrabs: () => map.spaceGrabs(),
    active,
    pointer(at, press): SelectPointer {
      adding = press.shift;
      pressedAt = map.worldAt(press.clientX, press.clientY);
      if (mode === 'paste') return 'drop';
      const thing = press.shift ? null : thingAt(scope, map, at, press);
      grabbed = thing !== null && holdsThing(selection, thing) ? at : null;
      carried = null;
      return grabbed === null ? 'select' : 'grab';
    },
    hovered(node) {
      if (node !== null && hovered !== null && sameNode(node, hovered)) return;
      hovered = node;
      if (refused !== null && (node === null || !sameNode(refused.at, node))) refused = null;
      restOn(node);
      draw();
    },
    dragged(_from, _to, done, pointer) {
      if (pressedAt === null) return;
      // The rectangle runs from the press to the pointer on the screen, whatever the ground's lift there.
      const at = map.worldAt(pointer.clientX, pointer.clientY);
      const box = {
        minX: Math.min(pressedAt.x, at.x),
        maxX: Math.max(pressedAt.x, at.x),
        minY: Math.min(pressedAt.y, at.y),
        maxY: Math.max(pressedAt.y, at.y),
      };
      map.marks.rectangle(done ? null : box);
      if (!done) return;
      const held = adding ? selection : NO_OBJECTS;
      const taken = thingsIn(scope, deps.kinds, box, map.lift, deps.filter(), held);
      if ('count' in taken) {
        deps.toast(tooManyText(taken.count));
        return;
      }
      setSelection(adding ? joined(selection, taken) : taken);
    },
    clicked(node, press) {
      grabbed = null;
      const thing = thingAt(scope, map, node, press);
      if (press.shift) {
        if (thing === null) return;
        const next = toggled(selection, thing);
        if (setSize(next) > MOST_SELECTED) deps.toast(tooManyText(setSize(next)));
        else setSelection(next);
        return;
      }
      setSelection(thing === null ? NO_OBJECTS : thingSet(thing));
    },
    dropped(node) {
      if (mode === 'paste') {
        pasteAt(node);
        return;
      }
      const from = grabbed;
      grabbed = null;
      if (from !== null) move(from, node);
      draw();
    },
    back(dragging) {
      if (dragging) {
        grabbed = null;
        map.marks.rectangle(null);
        draw();
        return true;
      }
      if (mode === 'paste') {
        mode = 'select';
        refused = null;
        deps.changed();
        draw();
        return true;
      }
      if (setSize(selection) === 0) return false;
      setSelection(NO_OBJECTS);
      return true;
    },
  });

  // The second click of a double click on a wall or gate has selected it alone; the double click takes its
  // whole run, which Delete then takes off in one step.
  const lifetime = new AbortController();
  map.canvas.addEventListener(
    'dblclick',
    (event) => {
      if (!active() || mode !== 'select' || event.shiftKey) return;
      const at = map.nodeAt(event.clientX, event.clientY);
      const thing = at === null ? null : thingAt(scope, map, at, event);
      if (thing?.kind !== 'landscape') return;
      const run = wallRun(scope, thing.node, deps.kinds);
      if (setSize(run) > MOST_SELECTED) deps.toast(tooManyText(setSize(run)));
      else if (setSize(run) > 1) setSelection(run);
    },
    { signal: lifetime.signal },
  );

  const toErase = (set: ObjectSet): ErasedObjects => ({
    nodes: set.nodes,
    units: set.units,
    shoals: new Set(
      scope.terrain.fish.flatMap(({ hx, hy }, index) =>
        set.shoals.has(hy * nodeWidth() + hx) ? [index] : [],
      ),
    ),
  });

  return {
    selected: () => selection,
    select: setSelection,
    pasting: () => mode === 'paste',
    copy() {
      const copied = copyObjects(scope, selection);
      if (copied === 'nothing') {
        deps.toast(own.needsSelection);
        return false;
      }
      if (copied === 'tooMany') {
        deps.toast(tooManyText(setSize(selection)));
        return false;
      }
      const { meta } = model;
      deps.clipboard.held = {
        copied,
        source: { mapId: meta.header.map, title: shownMapText(mapNameOf(meta) ?? meta.header.map) },
      };
      deps.changed();
      draw();
      return true;
    },
    paste() {
      if (deps.clipboard.held === null) {
        deps.toast(own.needsCopy);
        return;
      }
      mode = 'paste';
      grabbed = null;
      deps.changed();
      draw();
    },
    remove() {
      const count = setSize(selection);
      if (count === 0) return;
      asking = true;
      askAboutGroups({
        words: deps.words,
        scope,
        objects: selection,
        count,
        action: 'remove',
        isHeadquarters: deps.isHeadquarters,
        scale: map.scale(),
        confirmed(chosen, taken) {
          const [unit] = taken === 1 ? chosen.units : [];
          const name = unit === undefined ? null : deps.unitName(unit);
          const step =
            name === null
              ? { key: 'objects.steps.erase', params: { count: taken } }
              : { key: 'objects.properties.steps.remove', params: { kind: name } };
          eraseObjects(model, deps.history, scope.subMap, toErase(chosen), { name: step, stage: 'objects' });
        },
        closed() {
          asking = false;
          deps.keyboardBack();
          draw();
        },
      });
    },
    deselect: () => setSelection(NO_OBJECTS),
    selectAll() {
      const taken = thingsIn(scope, deps.kinds, EVERYWHERE, map.lift, deps.filter(), NO_OBJECTS);
      if ('count' in taken) deps.toast(tooManyText(taken.count));
      else setSelection(taken);
    },
    box() {
      const width = nodeWidth();
      let box: NodeRange | null = null;
      for (const node of selectedNodes()) {
        const hx = node % width;
        const hy = Math.floor(node / width);
        box = joinedRange(box, { x0: hx, x1: hx, y0: hy, y1: hy });
      }
      return box;
    },
    nodeOfThing,
    moveTo(thing, to) {
      const from = nodeOfThing(thing);
      if (from === null) return null;
      const set = thingSet(thing);
      const by = shiftBetween(from, to);
      if (by.du === 0 && by.dv === 0) return null;
      const edit = plan({ kind: 'move', set, by });
      if (typeof edit === 'string') return edit;
      moveAsking(set, by, edit, deps.toast);
      return null;
    },
    refresh() {
      const next = deps.selects();
      if (!next) {
        input.cancel();
        restOn(null);
        grabbed = null;
        if (mode === 'paste') mode = 'select';
        map.marks.rectangle(null);
        map.ghost(null);
      }
      shown = next;
      if (!next) {
        map.marks.selected(null);
        drawnRings = null;
      }
      draw();
    },
    dispose() {
      restOn(null);
      lifetime.abort();
      input.dispose();
      stopListening();
      map.marks.selected(null);
      map.marks.rectangle(null);
    },
  };
}
