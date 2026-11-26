import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  BRUSH_SIZE,
  type Brush,
  beginBrushStroke,
  brushFootprint,
  type GroundRules,
  HEIGHT_RANGE,
  STRENGTHS,
} from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render';
import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { NodeRange } from '../../layers/range.js';
import { focusBack, type MapPick } from '../../shell/armed.js';
import { letterOf } from '../../shell/keys.js';
import type { ToolHint } from '../../shell/mouse-line.js';
import { joinedBox } from '../../view/ground-colours.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import { createBrushInput } from './brush-input.js';
import { createNumberField } from './number-field.js';
import {
  brushOf,
  brushToolOf,
  groundName,
  materialsOf,
  openingOptions,
  steppedSize,
  strokeName,
  type TerrainOptions,
} from './options.js';
import { createGroundPalette, groupedGrounds, withRecent } from './palette.js';
import { stampSpacing, type Vertex, vertexOfNode } from './path.js';
import { createSlider } from './slider.js';
import { walkStripWithArrows } from './strip-keys.js';
import { createToolGrid } from './tool-grid.js';
import {
  ADDING_TOOLS,
  BRUSH_TOOLS,
  type BrushToolId,
  STAMP_REPEAT_MS,
  TOOL_LETTERS,
  TOOL_PICKS,
} from './tools.js';
import './terrain.css';

/** What the stage's tool does with the mouse and the keys, for the status bar. */
export interface ToolMouse {
  /** What the left button does. */
  readonly left: string;
  readonly keys: readonly ToolHint[];
}

/** What the stage asks of the map view. */
export interface TerrainMap {
  readonly canvas: HTMLCanvasElement;
  /** The node under a client point of the map, or null off the map or over the interface. */
  nodeAt(clientX: number, clientY: number): Tile | null;
  /** Whether a held Space gives the left button to grabbing the map. */
  spaceGrabs(): boolean;
  /** Whether the map waits for a pick, which takes the left button. */
  armed(): boolean;
  /** Outline `brush` round the vertex `at` on the map; null shows no outline. */
  outline(at: Vertex | null, brush: Brush): void;
  /** What the tool does now, or null once the stage is left. */
  setMouse(mouse: ToolMouse | null): void;
  arm(pick: MapPick): void;
  /** The material the hex line names at a node, or null on a map it names no ground of. */
  materialAt(node: Tile): string | null;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
}

export interface TerrainStageDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  /** The ground rules of the content the map is drawn with. */
  readonly rules: GroundRules;
  /** Each ground's colour, as the map's pages give it. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  readonly map: TerrainMap;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  /** Say a passing note by the status bar; the function returned takes it down while it still shows. */
  readonly say: (text: string) => () => void;
}

/** The Terrain stage: its tools, their options and the brush on the map (UI.md "Teren"). */
export interface TerrainStage {
  readonly element: HTMLElement;
  /** The stage opened, or was left: its brush, its keys and its mouse line go with it. */
  shown(open: boolean): void;
  /** The node under the pointer, or null off the map. */
  hover(node: Tile | null): void;
  /** The map was armed for a pick or released: the outline shows only while the brush has the left
   *  button. */
  armedChanged(): void;
  /** An undo or redo of a step of this stage ran: what it changed comes into view. */
  travelled(): void;
  dispose(): void;
}

const ALT_KEY = 'Alt';
const SMALLER_KEY = '[';
const LARGER_KEY = ']';
const SMALLER_CODE = 'BracketLeft';
const LARGER_CODE = 'BracketRight';

export function createTerrainStage(deps: TerrainStageDeps): TerrainStage {
  const { model, history, rules, map } = deps;
  const words = deps.words.terrain;
  const { terrain } = model.main;
  const lifetime = new AbortController();
  const waters = materialsOf(rules, 'water');

  const grounds = groupedGrounds(materialsOf(rules, 'ground')).flatMap((group) => group.materials);
  let options: TerrainOptions = openingOptions(rules, grounds[0] ?? '');
  let recent: readonly string[] = [];
  let open = false;
  let stroking = false;
  let hovered: Vertex | null = null;
  let footprint = brushFootprint(brushOf(options), terrain.width, terrain.height);
  /** The cells the model changed since the stage last looked, which an undo brings into view. */
  let changed: CellBox | null = null;
  const stopListening = model.listen((change) => {
    if (change.kind === 'cells' && change.subMap === null) changed = joinedBox(changed, change.box);
  });

  // ---------- the panel ----------
  const root = element('div', 'editor-stage__body editor-terrain');
  const tools = createToolGrid(words, (tool) => choose({ tool }));
  const title = element('h3', 'editor-terrain__title');
  /** Takes down the note of the last pick the map refused. */
  let unsay: (() => void) | null = null;
  const palette = createGroundPalette(words, grounds, {
    pick: (ground) => choose({ ground }),
    // A search for water finds its tool.
    waterTool: waters.length === 0 ? null : { names: waters, open: () => choose({ tool: 'water' }) },
    leave: () => tools.focus(options.tool),
  });
  void deps.swatches.then((swatches) => palette.setSwatches(swatches));

  const waterKind = createSegmented(waters, words.waterKind, (water) => choose({ water }));
  const syncWaterKeys = walkStripWithArrows(waterKind.element);
  const waterRow = row(words.waterKind, waterKind.element);
  waterRow.classList.add('editor-terrain__row--wide');
  const waterLabels = Object.fromEntries(
    waters.map((water) => [water, { label: groundName(words, water) }] as const),
  );

  const strength = createSlider(
    words.strength,
    words.strengthTip,
    { least: STRENGTHS[0] ?? 1, most: STRENGTHS[STRENGTHS.length - 1] ?? 1, step: 1 },
    (value) => choose({ strength: STRENGTHS.find((known) => known === value) ?? options.strength }),
  );
  const heightTip = formatMessage(words.heightTip, { min: HEIGHT_RANGE.least, max: HEIGHT_RANGE.most });
  const height = createSlider(words.height, heightTip, { ...HEIGHT_RANGE, step: 1 }, (value) =>
    choose({ height: value }),
  );
  const pickHeight = button('on-button editor-terrain__pick');
  write(pickHeight, words.pickHeight);
  setTip(pickHeight, words.pickHeightTip);
  const takeHeight = (at: Vertex): void => {
    choose({ height: terrain.lanes.elevation[at.row * terrain.width + at.column] ?? options.height });
    focusBack(pickHeight);
  };
  const vertexOf = (node: Tile): Vertex => vertexOfNode(node.col, node.row, terrain.width, terrain.height);
  pickHeight.addEventListener('click', () =>
    map.arm({
      purpose: words.pickingHeight,
      mouse: words.mouse.pickHeight,
      drag: null,
      stays: false,
      picked: (at) => takeHeight(vertexOf(at)),
      enter: (at) => takeHeight(vertexOf(at)),
      cancelled: () => focusBack(pickHeight),
    }),
  );
  const exactHeight = createNumberField(
    words.heightExact,
    heightTip,
    HEIGHT_RANGE,
    formatMessage(words.heightRefused, { min: HEIGHT_RANGE.least, max: HEIGHT_RANGE.most }),
    (value) => choose({ height: value }),
  );
  const heightLine = element('div', 'editor-terrain__height');
  heightLine.append(height.element, exactHeight.input);
  const heightBox = element('div', 'editor-terrain__section');
  heightBox.append(heightLine, exactHeight.note, pickHeight);

  const size = createSlider(words.size, words.sizeTip, BRUSH_SIZE, (value) => choose({ size: value }));
  const shape = createSegmented(['circle', 'square'] as const, words.shape, (next) =>
    choose({ shape: next }),
  );
  const syncShapeKeys = walkStripWithArrows(shape.element);
  const protect = createSwitch(words.protect, words.protectTip, (next) => choose({ protect: next }));
  const brushBox = element('div', 'editor-terrain__section');
  brushBox.append(size.element, row(words.shape, shape.element), row(words.protect, protect.element));

  const sections: readonly { readonly node: HTMLElement; readonly tools: readonly BrushToolId[] }[] = [
    { node: palette.element, tools: ['ground'] },
    { node: waterRow, tools: ['water'] },
    { node: strength.element, tools: ['raise', 'lower', 'smooth'] },
    { node: heightBox, tools: ['level'] },
    { node: brushBox, tools: BRUSH_TOOLS },
  ];
  root.append(tools.element, title, ...sections.map((section) => section.node));

  /** What the tool does with the mouse, as the status bar says it. */
  const mouseOf = (): ToolMouse => {
    const picks = TOOL_PICKS[options.tool];
    const pick: ToolHint = {
      inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
      does: picks === 'ground' ? words.mouse.pickGround : words.mouse.pickHeight,
    };
    const brush: ToolHint = {
      inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }],
      does: words.mouse.brushSize,
    };
    return { left: words.tools[options.tool].mouse, keys: [pick, brush] };
  };

  const drawOutline = (): void => map.outline(open && !map.armed() ? hovered : null, brushOf(options));

  const show = (): void => {
    const { tool } = options;
    tools.show(tool);
    write(title, words.tools[tool].name);
    // A control that leaves with its tool hands the keyboard to the tool's tile.
    const held = document.activeElement;
    for (const section of sections) {
      const hides = !section.tools.includes(tool);
      if (hides && held instanceof HTMLElement && section.node.contains(held)) tools.focus(tool);
      setHidden(section.node, hides);
    }
    palette.show(options.ground, recent);
    waterKind.update(waterLabels, options.water);
    syncWaterKeys();
    strength.show(options.strength);
    height.show(options.height);
    exactHeight.show(options.height);
    size.show(options.size);
    shape.update({ circle: { label: words.circle }, square: { label: words.square } }, options.shape);
    syncShapeKeys();
    protect.update(options.protect, true);
    if (open) map.setMouse(mouseOf());
    drawOutline();
  };

  /** Take a choice of the author's: the refusal of the last pick goes with it. */
  function choose(next: Partial<TerrainOptions>): void {
    // A stroke keeps the tool and the brush it began with.
    if (stroking) return;
    const before = options;
    options = { ...options, ...next };
    if (before.size !== options.size || before.shape !== options.shape)
      footprint = brushFootprint(brushOf(options), terrain.width, terrain.height);
    unsay?.();
    unsay = null;
    show();
  }

  /** Alt + click: take from the vertex the ground the hex line names there, or its height. */
  const pick = (at: Vertex): void => {
    const cell = at.row * terrain.width + at.column;
    if (TOOL_PICKS[options.tool] === 'height') {
      choose({ height: terrain.lanes.elevation[cell] ?? options.height });
      return;
    }
    const material =
      map.materialAt({ col: 2 * at.column + (at.row & 1), row: 2 * at.row }) ??
      terrain.names.materials[terrain.lanes.materials[cell] ?? 0] ??
      '';
    const paintedBy = rules.materials[rules.rankOf(material)]?.tool ?? null;
    if (paintedBy === 'ground') choose({ tool: 'ground', ground: material });
    else if (paintedBy === 'water') choose({ tool: 'water', water: material });
    else {
      unsay?.();
      unsay = deps.say(formatMessage(words.unpaintable, { ground: groundName(words, material) }));
    }
  };

  const input = createBrushInput({
    canvas: map.canvas,
    vertexAt(clientX, clientY) {
      const node = map.nodeAt(clientX, clientY);
      return node === null ? null : vertexOf(node);
    },
    spaceGrabs: () => map.spaceGrabs(),
    paints: () => open && !map.armed() && !deps.busy(),
    pick,
    begin() {
      if (options.tool === 'ground') recent = withRecent(recent, options.ground);
      const stroke = beginBrushStroke(
        model,
        history,
        rules,
        brushToolOf(options),
        { protectHandPicked: options.protect },
        strokeName(options, words),
      );
      const stamps = footprint;
      const adds = ADDING_TOOLS.has(options.tool);
      return {
        stroke,
        stamp: (at) => stroke.stamp(stamps.stamp(at.column, at.row)),
        spacing: stampSpacing(options.size),
        reachesPointer: !adds,
        repeatMs: adds ? STAMP_REPEAT_MS : null,
      };
    },
    stroking(state) {
      stroking = state === 'began';
      if (stroking) return;
      changed = null;
      if (state === 'cancelled') deps.say(words.strokeCancelled);
      show();
    },
  });

  // A press on the map takes the keyboard from the panel; once the button is up the panel holds it,
  // never the page, so Tab goes on from the tools and the arrows still pan.
  root.tabIndex = -1;
  map.canvas.addEventListener(
    'pointerup',
    () => {
      const held = document.activeElement;
      if (open && !map.armed() && !deps.busy() && (held === null || held === document.body))
        root.focus({ preventScroll: true });
    },
    { signal: lifetime.signal },
  );

  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isFieldKey(event) || deps.busy() || map.armed()) return;
      const smaller = event.key === SMALLER_KEY || event.code === SMALLER_CODE;
      const larger = event.key === LARGER_KEY || event.code === LARGER_CODE;
      if (smaller || larger) {
        event.preventDefault();
        choose({ size: steppedSize(options.size, larger ? 1 : -1) });
        return;
      }
      // A held letter chooses its tool once (UI.md "Keyboard").
      if (event.shiftKey || event.repeat) return;
      const letter = letterOf(event);
      const tool = BRUSH_TOOLS.find((id) => TOOL_LETTERS[id] === letter);
      if (tool === undefined) return;
      event.preventDefault();
      choose({ tool });
    },
    { signal: lifetime.signal },
  );

  show();
  return {
    element: root,
    shown(next) {
      if (open === next) return;
      open = next;
      if (!next) input.end();
      map.setMouse(next ? mouseOf() : null);
      drawOutline();
    },
    hover(node) {
      const next = node === null ? null : vertexOf(node);
      if (next?.column === hovered?.column && next?.row === hovered?.row) return;
      hovered = next;
      drawOutline();
    },
    armedChanged: drawOutline,
    travelled() {
      const box = changed;
      changed = null;
      if (box === null) return;
      map.reveal({ x0: 2 * box.minCol, x1: 2 * box.maxCol + 1, y0: 2 * box.minRow, y1: 2 * box.maxRow });
    },
    dispose() {
      lifetime.abort();
      input.dispose();
      stopListening();
    },
  };
}

/** A named control on one line. */
function row(label: string, control: HTMLElement): HTMLElement {
  const line = element('div', 'editor-terrain__row');
  const caption = element('span', '');
  write(caption, label);
  line.append(caption, control);
  return line;
}
