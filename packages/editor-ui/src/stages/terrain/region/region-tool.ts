import type { History } from '@open-northland/editor/history';
import {
  cellsBetween,
  fitsSomewhere,
  type MapModel,
  type MapScopeModel,
  placeFits,
  placeNear,
  type Region,
} from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  backgroundLift,
  type ClipboardEntry,
  commitRegionEdit,
  copiedEntry,
  copyRegion,
  fragmentCells,
  type GroundRules,
  planRegionEdit,
  type RegionBackground,
  type RegionClipboard,
  type RegionEdit,
  type RegionRefusal,
  type RegionRequest,
  type RegionSource,
  type RegionTurn,
  regionLoses,
  type SeatsLacking,
  seatsLacking,
  turnedEntry,
  withoutKeptTurn,
} from '@open-northland/editor/terrain';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import { MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES, type ScriptDocument } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import type { Tile } from '@open-northland/world-view/picking';
import { createSelectInput } from '../../../brush/select-input.js';
import type { ToastActions } from '../../../controls/toast.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { mapNameOf, shownMapText } from '../../../shell/map-text.js';
import { leftOutText } from '../../../units/left-out.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import type { FillChoices } from './fill-forms.js';
import { createFragmentShelf, type FragmentShelfDeps } from './fragment-shelf.js';
import { listenRegionKeys } from './keys.js';
import { createBareRegions, regionColours } from './region-colours.js';
import { createRegionFills } from './region-fills.js';
import type { RegionOverlayView } from './region-overlay.js';
import { createRegionPanel } from './region-panel.js';
import { askBeforeRegionEdit, type RegionAction } from './region-question.js';

/** What the tool asks of the map view. */
export interface RegionMap {
  readonly canvas: HTMLCanvasElement;
  nodeAt(clientX: number, clientY: number): Tile | null;
  spaceGrabs(): boolean;
  /** Draw the selection and the ghost; null draws neither. */
  show(view: RegionOverlayView | null): void;
}

export interface RegionToolDeps {
  readonly words: EditorMessages['terrain'];
  readonly shell: EditorMessages['shell'];
  readonly slots: EditorMessages['rules']['slots'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly rules: GroundRules;
  readonly isHeadquarters: HeadquartersTest;
  /** The tab's copied region, which another map may have copied. */
  readonly clipboard: RegionClipboard;
  /** The author's saved fragments, and what reads and makes one. */
  readonly fragments: Pick<FragmentShelfDeps, 'store' | 'names' | 'stamp'>;
  /** Each ground's colour, as the map's pages give it, which the ghost is drawn in. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** What the fills of the selection read of the stage and keep for it. */
  readonly choices: FillChoices;
  /** Holds the editor still while a fill is written band by band, or lets it go. */
  readonly hold: (held: boolean) => void;
  /** Hands the keyboard to the stage's panel. */
  readonly home: () => void;
  readonly map: RegionMap;
  /** Whether the tool is chosen on its open stage and the map is free. */
  readonly chosen: () => boolean;
  /** The interface scale of the editor's plane, which a question takes. */
  readonly scale: () => number;
  readonly say: (text: string, actions?: ToastActions) => void;
  readonly quiet: () => void;
  /** What the left button does changed: the mouse line follows. */
  readonly moused: () => void;
}

/** What the left button does: drag a selection, put down a copy, or put down what moves. */
export type RegionMode = 'select' | 'paste' | 'move';

export interface RegionTool {
  readonly panel: HTMLElement;
  /** Whether the tool shows: chosen on its open stage. Leaving it ends a paste and a move. */
  setShown(shown: boolean): void;
  /** The node under the pointer, told as the view moves too, which the ghost follows. */
  hover(node: Tile | null): void;
  mode(): RegionMode;
  /** Whether a selection stands, which Esc and the right button let go of. */
  selected(): boolean;
  /** The cells selected, null for none. */
  selection(): CellBox | null;
  /** Ctrl + V: the ghost of the clipboard follows the pointer; says why not without one. */
  paste(): void;
  dispose(): void;
}

/** The number a refusal names: the most units, family links or shoals a map holds. */
const MOST_OF: Partial<Readonly<Record<RegionRefusal, number>>> = {
  units: MAX_LONG_LIST_ENTRIES,
  families: MAX_LONG_LIST_ENTRIES,
  shoals: MAX_FISH_SWARMS,
};

/** „Zaznacz” of the Terrain stage: selects cells and works the clipboard. A paste is sticky until Esc or
 *  the right button, a move keeps its source until the drop, and what a paste or a cut would take off
 *  the map is asked first. */
export function createRegionTool(deps: RegionToolDeps): RegionTool {
  const { model, scope, history, rules, map } = deps;
  const words = deps.words.region;
  const lifetime = new AbortController();
  const terrain = () => scope.terrain;
  let shown = false;
  let mode: RegionMode = 'select';
  let selection: CellBox | null = null;
  let dragging: CellBox | null = null;
  /** The node the drag's cells reach to while it lasts. */
  let draggedTo: Tile | null = null;
  let moving: (ClipboardEntry & { readonly from: CellBox }) | null = null;
  let hovered: Tile | null = null;
  /** The refusal of the last drop and where it was refused; it goes when the ghost moves. */
  let refused: { readonly at: string; readonly text: string } | null = null;
  let asking = false;
  let withObjects = true;
  /** „Bez tła”: a paste leaves the region's background off the map. */
  let bareGround = false;
  let committing = false;
  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  void deps.swatches.then((read) => {
    swatches = read;
    colours = new WeakMap();
    bare.recolour();
    draw();
  });
  let colours = new WeakMap<Region, Uint32Array>();
  const active = (): boolean => shown && deps.chosen() && !asking;

  // ---------- the panel ----------
  const panel = createRegionPanel({
    words: deps.words,
    shell: deps.shell,
    mapId: () => model.meta.header.map,
    copy: () => copy(),
    cut: () => cut(),
    paste: () => paste(),
    startMove: () => startMove(),
    deselect: () => deselect(),
    turn: (how) => turn(how),
    withObjects: (next) => {
      withObjects = next;
      update();
      draw();
    },
    withoutBackground: (next) => {
      bareGround = next;
      update();
      draw();
    },
  });
  const fills = createRegionFills({
    words: deps.words,
    shell: deps.shell,
    model,
    scope,
    history,
    rules,
    swatches: deps.swatches,
    choices: deps.choices,
    selection: () => selection,
    scale: deps.scale,
    asking: (open) => {
      asking = open;
    },
    hold: deps.hold,
    home: deps.home,
    say: deps.say,
    quiet: deps.quiet,
  });
  const shelf = createFragmentShelf({
    words: deps.words,
    shell: deps.shell,
    slots: deps.slots,
    ...deps.fragments,
    rules,
    swatches: deps.swatches,
    hasSelection: () => selection !== null,
    selected: () => (selection === null ? null : copyRegion(scope, fragmentCells(selection), rules)),
    mapName: () => source().title,
    language: () => model.meta.language,
    seats: () => scope.script.seats,
    scale: deps.scale,
    say: deps.say,
    asking: (open) => {
      asking = open;
    },
    take(region, { id, name }) {
      deps.clipboard.held = copiedEntry(region, { mapId: id, title: name, fragment: true });
      paste();
    },
  });
  panel.element.append(fills.element, shelf.element);

  const entry = (): ClipboardEntry | null =>
    mode === 'move' ? moving : mode === 'paste' ? deps.clipboard.held : null;
  /** The open map, as a region copied on it names it. */
  const source = (): RegionSource => {
    const { meta } = model;
    return { mapId: meta.header.map, title: shownMapText(mapNameOf(meta) ?? meta.header.map) };
  };
  /** What of `region` stays behind or loses its owner on the map shown, its seats lacking there: once per
   *  region and list of seats, never per move of the pointer. */
  const lackingSeen = new WeakMap<
    Region,
    { readonly seats: ScriptDocument['seats']; readonly lacking: SeatsLacking }
  >();
  const lackingOf = (region: Region): SeatsLacking => {
    const { seats } = scope.script;
    const known = lackingSeen.get(region);
    if (known?.seats === seats) return known.lacking;
    const lacking = seatsLacking(region, new Set(seats.map((entry) => entry.seat)));
    lackingSeen.set(region, { seats, lacking });
    return lacking;
  };
  /** What a drop would leave out, as the ghost says it before the click; a move carries all. */
  const lackingText = (region: Region): string[] => {
    if (!withObjects || mode === 'move') return [];
    const { seatless, unowned } = lackingOf(region);
    const tag = bcp47Tag();
    return [
      ...(seatless === 0 ? [] : [countText(words.ghostSeatless, seatless, tag)]),
      ...(unowned === 0 ? [] : [countText(words.ghostUnowned, unowned, tag)]),
    ];
  };

  const update = (): void => {
    const held = deps.clipboard.held;
    panel.show({
      mode,
      box: dragging ?? selection,
      selection,
      held,
      turning: mode === 'move' ? moving : held,
      withObjects,
      withoutBackground: bareGround,
      // Found only while the switch is on: it costs a pass over the region.
      hasBackground: held === null || !bareGround ? null : bare.backgroundOf(held.region) !== null,
    });
    fills.update();
    shelf.update();
    deps.moused();
  };

  // ---------- the map ----------
  const coloursOf = (region: Region): Uint32Array => {
    const known = colours.get(region);
    if (known !== undefined) return known;
    const out = regionColours(region, rules, swatches);
    colours.set(region, out);
    return out;
  };
  const bare = createBareRegions(coloursOf);
  /** The background a paste leaves out as the switch stands: none for a move, which carries all. */
  const leftOut = (region: Region): RegionBackground | null =>
    mode === 'paste' && bareGround ? bare.backgroundOf(region) : null;
  const placeKey = (place: { readonly u: number; readonly v: number }) => `${place.u} ${place.v}`;
  const draw = (): void => {
    if (!shown) {
      map.show(null);
      return;
    }
    const box = dragging ?? selection;
    const held = entry();
    const place = held === null || hovered === null ? null : placeNear(held.region, hovered.col, hovered.row);
    const ghost =
      held === null || place === null || hovered === null
        ? null
        : (() => {
            const layout = words.layouts[held.layout];
            const refusal =
              refused?.at === placeKey(place)
                ? refused.text
                : placeFits(held.region, place, terrain())
                  ? null
                  : offMapText(held.region);
            const background = leftOut(held.region);
            const drawn =
              background === null
                ? { region: held.region, colours: coloursOf(held.region) }
                : bare.ghostOf(held.region, background);
            return {
              ...drawn,
              raise:
                background === null || refusal !== null
                  ? 0
                  : backgroundLift(terrain(), held.region, place, background),
              place,
              label:
                refusal ??
                [
                  formatMessage(mode === 'move' ? words.ghostMove : words.ghostPaste, { layout }),
                  ...lackingText(held.region),
                ].join(words.ghostJoint),
              refused: refusal !== null,
              pointer: { hx: hovered.col, hy: hovered.row },
            };
          })();
    map.show({
      selection: box === null ? null : { cells: box, note: mode === 'move' ? words.source : null },
      ghost,
    });
  };

  /** Why the region does not fit where it hangs: past the map's edge there, or nowhere, larger than the
   *  map or as large with its rows half a cell over from the map's. */
  const offMapText = (region: Region): string => {
    const { width, height } = terrain();
    if (fitsSomewhere(region, { width, height })) return words.refusals.offMap;
    return region.columns > width || region.rows > height
      ? formatMessage(words.refusals.tooBig, { columns: region.columns, rows: region.rows, width, height })
      : words.refusals.shiftedRows;
  };

  // ---------- the actions ----------
  const setMode = (next: RegionMode): void => {
    mode = next;
    refused = null;
    update();
    draw();
  };
  function copy(): void {
    if (selection === null) {
      deps.say(words.needsSelection);
      return;
    }
    deps.clipboard.held = copiedEntry(copyRegion(scope, selection, rules), source());
    deps.quiet();
    update();
  }
  function cut(): void {
    if (selection === null) {
      deps.say(words.needsSelection);
      return;
    }
    if (!withObjects) {
      deps.say(words.cutNeedsObjects);
      return;
    }
    const region = copyRegion(scope, selection, rules);
    // The clipboard takes the region only once the cut lands: a cancelled one keeps the copy before.
    run({ region, from: selection, to: null, objects: withObjects }, 'cut', () => {
      deps.clipboard.held = copiedEntry(region, source());
    });
  }
  function paste(): void {
    if (deps.clipboard.held === null) {
      deps.say(words.needsCopy);
      return;
    }
    deps.quiet();
    moving = null;
    setMode('paste');
  }
  function startMove(): void {
    if (selection === null) {
      deps.say(words.needsSelection);
      return;
    }
    deps.quiet();
    moving = { ...copiedEntry(copyRegion(scope, selection, rules), source()), from: selection };
    setMode('move');
  }
  /** Ctrl + A: the whole map, a paste given up for it; a move keeps its source. */
  function selectAll(): void {
    if (mode === 'move') return;
    const { width, height } = terrain();
    selection = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
    setMode('select');
  }
  function deselect(): void {
    selection = null;
    if (mode === 'move') moving = null;
    setMode(mode === 'move' ? 'select' : mode);
  }
  function turn(how: RegionTurn): void {
    if (mode === 'move' && moving !== null) moving = { ...turnedEntry(moving, how), from: moving.from };
    else if (deps.clipboard.held !== null) deps.clipboard.held = turnedEntry(deps.clipboard.held, how);
    else {
      deps.say(words.needsCopy);
      return;
    }
    deps.quiet();
    // A turn shows at once: the ghost follows the pointer before „Wklej” is pressed.
    setMode(mode === 'select' ? 'paste' : mode);
  }
  /** `request` planned from the map as it stands, or null after saying why it changes nothing. */
  function plan(request: RegionRequest): RegionEdit | null {
    const edit = planRegionEdit(model, scope.subMap, request, rules, deps.isHeadquarters);
    if (!('refused' in edit)) return edit;
    const text = formatMessage(words.refusals[edit.refused], { most: MOST_OF[edit.refused] ?? '' });
    if (request.to === null) deps.say(text);
    else refused = { at: placeKey(request.to), text };
    draw();
    return null;
  }
  /** Plans `request` and puts it in place, asking first when it takes units off the map; `landed`
   *  runs once it is in place. */
  function run(request: RegionRequest, action: RegionAction, landed: () => void = () => {}): void {
    const edit = plan(request);
    if (edit === null) return;
    if (!regionLoses(edit.lost)) {
      commit(edit);
      landed();
      return;
    }
    asking = true;
    askBeforeRegionEdit({
      words,
      edit,
      action,
      model,
      scale: deps.scale(),
      confirmed() {
        commit(edit);
        landed();
      },
      closed: () => {
        asking = false;
      },
    });
  }
  function commit(edit: RegionEdit): void {
    committing = true;
    try {
      commitRegionEdit(model, history, rules, edit);
    } finally {
      committing = false;
    }
    deps.quiet();
    const left = leftOutText(words.left, edit.left, deps.shell);
    if (left !== '') deps.say(left);
    if (edit.from !== null && edit.to !== null) {
      // A move ends with its drop, and what it took leaves the selection.
      moving = null;
      selection = null;
      setMode('select');
      return;
    }
    update();
    draw();
  }
  const drop = (node: Tile): void => {
    const held = entry();
    if (held === null) return;
    // The ghost and a refusal show where the drop landed.
    hovered = node;
    const to = placeNear(held.region, node.col, node.row);
    if (!placeFits(held.region, to, terrain())) {
      draw();
      return;
    }
    const from = mode === 'move' ? (moving?.from ?? null) : null;
    const background = leftOut(held.region);
    run(
      { region: held.region, from, to, objects: withObjects, ...(background === null ? {} : { background }) },
      from === null ? 'paste' : 'move',
    );
  };

  const input = createSelectInput({
    canvas: map.canvas,
    nodeAt: (x, y) => map.nodeAt(x, y),
    spaceGrabs: () => map.spaceGrabs(),
    active,
    pointer: () => (mode === 'select' ? 'select' : 'drop'),
    hovered(node) {
      if (node?.col === hovered?.col && node?.row === hovered?.row) return;
      hovered = node;
      if (mode !== 'select') draw();
    },
    dragged(from, to, done) {
      // The drag is told every move of the pointer; its cells change only with its node.
      if (!done && dragging !== null && draggedTo?.col === to.col && draggedTo.row === to.row) return;
      draggedTo = done ? null : to;
      const cells = cellsBetween({ hx: from.col, hy: from.row }, { hx: to.col, hy: to.row }, terrain());
      deps.quiet();
      if (done) {
        selection = cells;
        dragging = null;
      } else dragging = cells;
      update();
      draw();
    },
    clicked() {
      // A press without a drag lets the selection go.
      selection = null;
      update();
      draw();
    },
    dropped: (node) => drop(node),
    back(wasDragging) {
      if (wasDragging) {
        dragging = null;
        update();
        draw();
        return true;
      }
      if (mode === 'paste') setMode('select');
      else if (mode === 'move') {
        moving = null;
        setMode('select');
      } else if (selection !== null) deselect();
      else return false;
      return true;
    },
  });

  listenRegionKeys({ active, selectAll, copy, cut, paste, startMove, turn }, lifetime.signal);

  // A move is planned from the map as it stood: another change of it ends the move.
  const stopListening = model.listen(() => {
    if (committing || mode !== 'move') return;
    moving = null;
    setMode('select');
  });

  update();
  return {
    panel: panel.element,
    setShown(next) {
      if (next === shown) return;
      shown = next;
      if (!next) {
        input.cancel();
        dragging = null;
        moving = null;
        mode = 'select';
        refused = null;
        if (deps.clipboard.held !== null) deps.clipboard.held = withoutKeptTurn(deps.clipboard.held);
        update();
      }
      draw();
    },
    hover(node) {
      // The ghost a question is about stays where it was dropped.
      if (!asking) input.hover(node);
    },
    mode: () => mode,
    selected: () => selection !== null,
    selection: () => selection,
    paste,
    dispose() {
      lifetime.abort();
      input.dispose();
      fills.dispose();
      shelf.dispose();
      stopListening();
      map.show(null);
    },
  };
}
