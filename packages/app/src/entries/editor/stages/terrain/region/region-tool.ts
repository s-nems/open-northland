import { MAX_FISH_SWARMS, MAX_LONG_LIST_ENTRIES, type ScriptDocument } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import {
  cellsBetween,
  fitsSomewhere,
  interiorTriangle,
  type MapModel,
  type MapScopeModel,
  placeFits,
  placeNear,
  type Region,
  regionVertex,
  TRIANGLE_CORNERS,
  vertexIndexAt,
} from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  commitRegionEdit,
  copyRegion,
  type GroundRules,
  planRegionEdit,
  type RegionEdit,
  type RegionRefusal,
  type RegionRequest,
  regionLoses,
  type SeatsLacking,
  seatsLacking,
} from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import { button, element, setDisabled, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { isFieldKey } from '../../../../../hud/hotkeys.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import { letterOf } from '../../../shell/keys.js';
import { mapNameOf, shownMapText } from '../../../shell/map-text.js';
import { createSelectInput } from '../../../shell/select-input.js';
import { leftOutText } from '../../../units/left-out.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import {
  type ClipboardEntry,
  copiedEntry,
  isResampled,
  type RegionClipboard,
  type RegionSource,
  type RegionTurn,
  turnedEntry,
  withoutKeptTurn,
} from './clipboard.js';
import type { FillChoices } from './fill-forms.js';
import { createRegionFills } from './region-fills.js';
import type { RegionOverlayView } from './region-overlay.js';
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
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly rules: GroundRules;
  readonly isHeadquarters: HeadquartersTest;
  /** The tab's copied region, which another map may have copied. */
  readonly clipboard: RegionClipboard;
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
  readonly say: (text: string) => void;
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
  mode(): RegionMode;
  /** Whether a selection stands, which Esc and the right button let go of. */
  selected(): boolean;
  /** The cells selected, null for none. */
  selection(): CellBox | null;
  /** Ctrl + V: the ghost of the clipboard follows the pointer; says why not without one. */
  paste(): void;
  dispose(): void;
}

/** The colour a ground the map's pages give none is drawn in, a mid grey. An editor design value. */
const UNREAD_GROUND = 0x808080;
/** The letters of the tool's actions, with Ctrl or Cmd for the clipboard's. */
const LETTERS = {
  all: 'a',
  copy: 'c',
  cut: 'x',
  paste: 'v',
  move: 'd',
  mirrorX: 'x',
  mirrorY: 'y',
  halfTurn: 'o',
} as const;
export const KEY_NAMES = {
  all: 'Ctrl + A',
  copy: 'Ctrl + C',
  cut: 'Ctrl + X',
  paste: 'Ctrl + V',
  move: 'D',
  deselect: 'Esc',
  mirrorX: 'X',
  mirrorY: 'Y',
  halfTurn: 'O',
  quarterTurn: 'Shift + O',
} as const;
/** The number a refusal names: the most units, family links or shoals a map holds. */
const MOST_OF: Partial<Readonly<Record<RegionRefusal, number>>> = {
  units: MAX_LONG_LIST_ENTRIES,
  families: MAX_LONG_LIST_ENTRIES,
  shoals: MAX_FISH_SWARMS,
};

/**
 * „Zaznacz” of the Terrain stage: a drag selects the cells a screen rectangle covers;
 * „Kopiuj”, „Wytnij”, „Wklej” and „Przenieś” work the clipboard and the map, „Odbij w poziomie”, „Odbij w
 * pionie”, „Obróć o 180°” and „Obróć o 90°” lay the clipboard out, and „Razem z obiektami” says whether
 * objects and units go along. A paste is sticky until Esc or the right button; a move keeps its source
 * until the drop. What a paste or a cut would take off the map is asked first; a refused one says why
 * under the pointer and pastes nothing. A region copied on another map names that map and says whose
 * its units are here.
 */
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
  let committing = false;
  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  void deps.swatches.then((read) => {
    swatches = read;
    colours = new WeakMap();
    draw();
  });
  let colours = new WeakMap<Region, Uint32Array>();
  const active = (): boolean => shown && deps.chosen() && !asking;

  // ---------- the panel ----------
  const panel = element('div', 'editor-terrain__section editor-region');
  const state = element('p', 'editor-note');
  const actionButton = (label: string, tip: string, key: string, run: () => void) => {
    const control = button('on-button');
    write(control, label);
    control.addEventListener('click', run);
    return { control, tip: formatMessage(deps.words.toolTip, { tip, key }) };
  };
  const actions = {
    copy: actionButton(words.copy, words.copyTip, KEY_NAMES.copy, () => copy()),
    cut: actionButton(words.cut, words.cutTip, KEY_NAMES.cut, () => cut()),
    paste: actionButton(words.paste, words.pasteTip, KEY_NAMES.paste, () => paste()),
    move: actionButton(words.move, words.moveTip, KEY_NAMES.move, () => startMove()),
    deselect: actionButton(words.deselect, words.deselectTip, KEY_NAMES.deselect, () => deselect()),
  };
  const turns = {
    mirrorX: actionButton(words.mirrorX, words.mirrorXTip, KEY_NAMES.mirrorX, () => turn('mirrorX')),
    mirrorY: actionButton(words.mirrorY, words.mirrorYTip, KEY_NAMES.mirrorY, () => turn('mirrorY')),
    halfTurn: actionButton(words.halfTurn, words.halfTurnTip, KEY_NAMES.halfTurn, () => turn('halfTurn')),
    quarterTurn: actionButton(words.quarterTurn, words.quarterTurnTip, KEY_NAMES.quarterTurn, () =>
      turn('quarterTurn'),
    ),
  };
  const actionRow = element('div', 'editor-region__actions');
  actionRow.append(...Object.values(actions).map(({ control }) => control));
  const layoutLabel = element('h4', 'editor-terrain__label');
  write(layoutLabel, words.layout);
  const turnRow = element('div', 'editor-region__actions');
  turnRow.append(...Object.values(turns).map(({ control }) => control));
  const copied = element('p', 'editor-note');
  const objectsSwitch = createSwitch(
    words.withObjects,
    formatMessage(deps.words.toolTip, { tip: words.withObjectsTip, key: 'Enter' }),
    (next) => {
      withObjects = next;
      update();
      draw();
    },
  );
  const switchRow = element('div', 'editor-terrain__row');
  const switchLabel = element('span', '');
  write(switchLabel, words.withObjects);
  switchRow.append(switchLabel, objectsSwitch.element);
  const stays = element('p', 'editor-note');
  write(stays, words.stays);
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
  panel.append(state, actionRow, layoutLabel, turnRow, copied, switchRow, stays, fills.element);

  const entry = (): ClipboardEntry | null =>
    mode === 'move' ? moving : mode === 'paste' ? deps.clipboard.held : null;
  const sizeOf = (box: CellBox) => ({
    columns: box.maxCol - box.minCol + 1,
    rows: box.maxRow - box.minRow + 1,
  });
  /** The open map, as a region copied on it names it. */
  const source = (): RegionSource => {
    const { meta } = model;
    return { mapId: meta.identity.id, title: shownMapText(mapNameOf(meta) ?? meta.identity.id) };
  };
  /** What the clipboard holds: its size and layout, the map it came from when that is another one,
   *  whose its units are here then, and what a quarter turn did to it. */
  const copiedText = (held: ClipboardEntry): string => {
    const otherMap = held.source.mapId !== model.meta.identity.id;
    const size = { columns: held.region.columns, rows: held.region.rows, layout: words.layouts[held.layout] };
    return joinSentences(deps.shell, [
      otherMap
        ? formatMessage(words.copiedFrom, { ...size, map: held.source.title })
        : formatMessage(words.copied, size),
      ...(otherMap && held.region.units.length > 0 ? [words.seatsByNumber] : []),
      ...(isResampled(held.layout) ? [words.resampled, ...brokenText(held)] : []),
    ]);
  };
  /** Which of the region's roads and walls a quarter turn breaks into more pieces, with the counts. */
  const brokenText = ({ quarter }: ClipboardEntry): string[] => {
    if (quarter === null) return [];
    const parts = (['walls', 'roads'] as const).flatMap((line) =>
      quarter.after[line] > quarter.before[line]
        ? [
            formatMessage(words.brokenParts[line], {
              before: quarter.before[line],
              after: quarter.after[line],
            }),
          ]
        : [],
    );
    return parts.length === 0
      ? []
      : [formatMessage(words.brokenLines, { list: parts.join(words.leftJoint) })];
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
  /** What a drop would leave out, as the ghost says it before the click. */
  const lackingText = (region: Region): string[] => {
    if (!withObjects) return [];
    const { seatless, unowned } = lackingOf(region);
    const tag = bcp47Tag();
    return [
      ...(seatless === 0
        ? []
        : [formatMessage(pluralForm(seatless, words.ghostSeatless, tag), { count: seatless })]),
      ...(unowned === 0
        ? []
        : [formatMessage(pluralForm(unowned, words.ghostUnowned, tag), { count: unowned })]),
    ];
  };

  const update = (): void => {
    const box = dragging ?? selection;
    write(
      state,
      mode === 'paste'
        ? words.pasting
        : mode === 'move'
          ? words.moving
          : box === null
            ? words.idle
            : formatMessage(words.selected, sizeOf(box)),
    );
    const held = deps.clipboard.held;
    const turning = mode === 'move' ? moving : held;
    for (const [name, { control, tip }] of Object.entries(actions)) {
      const needsSelection = name !== 'paste';
      const waits = needsSelection ? selection === null : held === null;
      setDisabled(control, waits);
      setTip(control, waits ? (needsSelection ? words.needsSelection : words.needsCopy) : tip);
    }
    // Without objects a cut would take nothing off: the ground has no empty state.
    if (selection !== null && !withObjects) {
      setDisabled(actions.cut.control, true);
      setTip(actions.cut.control, words.cutNeedsObjects);
    }
    for (const { control, tip } of Object.values(turns)) {
      setDisabled(control, turning === null);
      setTip(control, turning === null ? words.needsCopy : tip);
    }
    actions.paste.control.setAttribute('aria-pressed', String(mode === 'paste'));
    write(copied, held === null ? words.nothingCopied : copiedText(held));
    objectsSwitch.update(withObjects, true);
    fills.update();
    deps.moused();
  };

  // ---------- the map ----------
  /** Each triangle's colour in `region`: its material's, the lowest-priority one of its corners. */
  const coloursOf = (region: Region): Uint32Array => {
    const known = colours.get(region);
    if (known !== undefined) return known;
    const ranks = region.names.materials.map((name) => rules.rankOf(name));
    const out = new Uint32Array(region.columns * region.rows * 2);
    for (let row = 0; row < region.rows; row++) {
      for (let column = 0; column < region.columns; column++) {
        const [u, v] = regionVertex(region, row, column);
        for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
          if (!interiorTriangle(region, row, column, triangle)) continue;
          let rank = 0;
          for (const [du, dv] of TRIANGLE_CORNERS[triangle]) {
            const at = vertexIndexAt(region, u + du, v + dv);
            rank = Math.max(rank, ranks[region.vertices.materials[at] ?? 0] ?? 0);
          }
          const name = rules.materials[rank]?.name ?? '';
          out[(row * region.columns + column) * 2 + slot] = swatches.get(name)?.colour ?? UNREAD_GROUND;
        }
      }
    }
    colours.set(region, out);
    return out;
  };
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
            return {
              region: held.region,
              colours: coloursOf(held.region),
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
      scale: deps.scale(),
      confirmed() {
        // The map may have changed under the question, an undo too: plan it again from the map now.
        const fresh = model.generation === edit.generation ? edit : plan(request);
        if (fresh === null) return;
        commit(fresh);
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
    const left = leftOutText(words, edit.left, deps.shell);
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
    const to = placeNear(held.region, node.col, node.row);
    if (!placeFits(held.region, to, terrain())) {
      draw();
      return;
    }
    const from = mode === 'move' ? (moving?.from ?? null) : null;
    run({ region: held.region, from, to, objects: withObjects }, from === null ? 'paste' : 'move');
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

  window.addEventListener(
    'keydown',
    (event) => {
      if (!active() || event.isComposing || event.altKey || event.repeat || isFieldKey(event)) return;
      const letter = letterOf(event);
      const command = event.ctrlKey || event.metaKey;
      const act = (run: () => void): void => {
        event.preventDefault();
        run();
      };
      if (command) {
        if (event.shiftKey) return;
        if (letter === LETTERS.all) act(selectAll);
        else if (letter === LETTERS.copy) act(copy);
        else if (letter === LETTERS.cut) act(cut);
        else if (letter === LETTERS.paste) act(paste);
        return;
      }
      if (letter === LETTERS.halfTurn && event.shiftKey) {
        act(() => turn('quarterTurn'));
        return;
      }
      if (event.shiftKey) return;
      if (letter === LETTERS.move) act(startMove);
      else if (letter === LETTERS.mirrorX) act(() => turn('mirrorX'));
      else if (letter === LETTERS.mirrorY) act(() => turn('mirrorY'));
      else if (letter === LETTERS.halfTurn) act(() => turn('halfTurn'));
    },
    { signal: lifetime.signal },
  );

  // A move is planned from the map as it stood: another change of it ends the move.
  const stopListening = model.listen(() => {
    if (committing || mode !== 'move') return;
    moving = null;
    setMode('select');
  });

  update();
  return {
    panel,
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
    mode: () => mode,
    selected: () => selection !== null,
    selection: () => selection,
    paste,
    dispose() {
      lifetime.abort();
      input.dispose();
      fills.dispose();
      stopListening();
      map.show(null);
    },
  };
}
