import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  BRUSH_SIZE,
  beginBrushStroke,
  beginRoadStroke,
  brushFootprint,
  type Cell,
  type GroundRules,
  groundFits,
  HEIGHT_RANGE,
  NO_TINT,
  ROAD_WIDTH,
  type RoadMode,
  type RoadStroke,
  roadFootprint,
  SMOOTH_TARGETS,
  STRENGTHS,
} from '@open-northland/editor/terrain';
import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { nodeBounds, type Tile } from '../../../../view/picking.js';
import { createBrushInput, type OpenStroke, type StrokeButton } from '../../brush/brush-input.js';
import { brushOutlineShape, type OutlineCentre, type OutlineShape } from '../../brush/outline.js';
import { nodesAlong, stampSpacing, stampsAlong, type Vertex, vertexOfNode } from '../../brush/path.js';
import { createNumberField } from '../../controls/number-field.js';
import { createSlider } from '../../controls/slider.js';
import { joinedRange, type NodeRange } from '../../layers/range.js';
import { focusBack, type MapPick } from '../../shell/armed.js';
import { brushStepOf, LARGER_KEY, letterOf, SMALLER_KEY } from '../../shell/keys.js';
import type { ToolHint, ToolMouse } from '../../shell/mouse-line.js';
import { keepKeyboardOnPanel } from '../../shell/panel-keyboard.js';
import type { ShowPlace } from '../../shell/show-on-map.js';
import { walkStripWithArrows } from '../../shell/strip-keys.js';
import type { GroundArt } from '../../view/ground-art.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import type { CellOutlineView } from './cell-outline.js';
import { createCellPictures } from './cell-picture.js';
import { createFixTool } from './fix-tool.js';
import { type GroundPlay, groundPlayText } from './ground-play.js';
import {
  brushOf,
  brushToolOf,
  groundName,
  liftOf,
  materialsOf,
  openingOptions,
  roadModeOf,
  steppedSize,
  strokeName,
  type TerrainOptions,
} from './options.js';
import { createGroundPalette, groupedGrounds, withRecent } from './palette.js';
import type { RegionClipboard } from './region/clipboard.js';
import type { RegionOverlayView } from './region/region-overlay.js';
import { createRegionTool } from './region/region-tool.js';
import { type RoadBlocker, roadBlockersText } from './road-blockers.js';
import { createTintPalette, swatchEntryOf, withRecentTint } from './tint-palette.js';
import { createToolGrid } from './tool-grid.js';
import {
  ADDING_TOOLS,
  BRUSH_TOOLS,
  isBrushTool,
  STAMP_REPEAT_MS,
  TOOL_IDS,
  TOOL_LETTERS,
  TOOL_PICKS,
  type ToolId,
} from './tools.js';
import { createWaterKinds, orderedWaters } from './water-kinds.js';
import type { WeatherOutlineView } from './weather-outline.js';
import { createWeatherTool } from './weather-tool.js';
import './terrain.css';

/** What the stage asks of the map view. */
export interface TerrainMap {
  readonly canvas: HTMLCanvasElement;
  /** The node under a client point of the map, or null off the map or over the interface. */
  nodeAt(clientX: number, clientY: number): Tile | null;
  /** Whether a held Space gives the left button to grabbing the map. */
  spaceGrabs(): boolean;
  /** Whether the map waits for a pick, which takes the left button. */
  armed(): boolean;
  /** The view's scale. */
  zoom(): number;
  /** Outline `shape` round the node `at` on the map; null shows no outline. */
  outline(at: OutlineCentre | null, shape: OutlineShape): void;
  /** Outline the hexes of `nodes`, which a road's stamp covers. */
  outlineNodes(nodes: readonly OutlineCentre[]): void;
  /** Whether the road's nodes are marked on the map. */
  roads(shown: boolean): void;
  /** What keeps the game from laying a road on a node in the shown world; null where a walker may
   *  stand, so the road lies. */
  roadBlocker(node: Tile): RoadBlocker | null;
  /** Draw the weather areas over the map; null draws none. */
  weather(view: WeatherOutlineView | null): void;
  /** What the tool does now, or null once the stage is left. */
  setMouse(mouse: ToolMouse | null): void;
  /** The tool armed by its name, which the status bar shows with the way back to the pointer; null for
   *  the pointer. */
  tool(name: string | null): void;
  arm(pick: MapPick): void;
  /** The material the hex line names at a node, or null on a map it names no ground of. */
  materialAt(node: Tile): string | null;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  readonly showPlace: ShowPlace;
  /** The cell whose ground is drawn under a client point, or null off the map or over the interface. */
  cellAt(clientX: number, clientY: number): Cell | null;
  /** Outline the cells „Popraw pole” works on; null outlines none. */
  cells(view: CellOutlineView | null): void;
  /** Draw the selection and the ghost of „Zaznacz”; null draws neither. */
  region(view: RegionOverlayView | null): void;
}

export interface TerrainStageDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  /** The ground rules of the content the map is drawn with. */
  readonly rules: GroundRules;
  /** Each ground's colour, as the map's pages give it. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** What the game does with each ground, which a swatch's tip says. */
  readonly plays: ReadonlyMap<string, GroundPlay>;
  /** The game's vertex colour table, null when the content has none. */
  readonly tintTable: Promise<readonly number[] | null>;
  /** The pages the map's ground is drawn from, which „Popraw pole” pictures its variants with; null
   *  under a ground the content's pages do not draw. */
  readonly groundArt: GroundArt | null;
  readonly map: TerrainMap;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  /** Say a passing note by the status bar; the function returned takes it down while it still shows. */
  readonly say: (text: string) => () => void;
  /** Whether a placed building's house record is a headquarters, which a seat's start is. */
  readonly isHeadquarters: HeadquartersTest;
  /** The session's copied region. */
  readonly clipboard: RegionClipboard;
  /** The interface scale of the editor's plane, which a question takes. */
  readonly scale: () => number;
  /** Holds the editor still, or lets it go: no key of the shell, save, autosave or switch of stage or
   *  map meanwhile. */
  readonly hold: (held: boolean) => void;
}

/** The Terrain stage: its tools, their options and the brush on the map. */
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
  /** Whether the pointer is chosen, whose click on a thing opens it in Obiekty. */
  pointing(): boolean;
  /** Esc with nothing of the tool's own left to undo: an armed tool goes down for the
   *  pointer. False where the pointer was chosen already. */
  putDown(): boolean;
  /** Whether the stage is open with a tool whose brush has a size, which the wheel may change. */
  brushed(): boolean;
  /** One step of that brush's size, larger (1) or smaller (-1), as `]` and `[` take. */
  resizeBrush(direction: 1 | -1): void;
  /** The nodes of „Zaznacz”'s selection while that tool is chosen, which F frames; else null. */
  framed(): NodeRange | null;
  dispose(): void;
}

const ALT_KEY = 'Alt';
const PASTE_LETTER = 'v';
const ESC_KEY = 'Esc';
const ENTER_KEY = 'Enter';

export function createTerrainStage(deps: TerrainStageDeps): TerrainStage {
  const { model, scope, history, rules, map } = deps;
  const words = deps.words.terrain;
  const { terrain } = scope;
  const lifetime = new AbortController();
  const waters = orderedWaters(materialsOf(rules, 'water'));
  const playOf = (ground: string): string => {
    const play = deps.plays.get(ground);
    return play === undefined ? '' : groundPlayText(words.play, play);
  };

  const grounds = groupedGrounds(materialsOf(rules, 'ground')).flatMap((group) => group.materials);
  let options: TerrainOptions = openingOptions(grounds[0] ?? '', waters[0] ?? '');
  let recent: readonly string[] = [];
  let recentTints: readonly number[] = [];
  let tintTable: readonly number[] | null = null;
  let open = false;
  let stroking = false;
  let hovered: Tile | null = null;
  let footprint = brushFootprint(brushOf(options), terrain.width, terrain.height);
  /** The nodes the model changed since the stage last looked, which an undo brings into view. */
  let changed: NodeRange | null = null;
  /** Whether the stroke in progress changed a tint. */
  let tintedSome = false;
  const stopListening = model.listen((change) => {
    if (change.subMap !== scope.subMap) return;
    if (change.kind === 'cells' && change.lane === 'tints') tintedSome = true;
    if (change.kind === 'cells') {
      const { minCol, maxCol, minRow, maxRow } = change.box;
      const nodes = { x0: 2 * minCol, x1: 2 * maxCol + 1, y0: 2 * minRow, y1: 2 * maxRow };
      changed = joinedRange(changed, nodes);
    } else if (change.kind === 'nodes' && change.lane === 'roads') {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = joinedRange(changed, { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy });
    }
  });

  // ---------- the panel ----------
  const root = element('div', 'editor-stage__body editor-terrain');
  const tools = createToolGrid(words, (tool) => choose({ tool }));
  const title = element('h3', 'editor-terrain__title');
  /** Takes down the note of the last pick the map refused. */
  let unsay: (() => void) | null = null;
  const say = (text: string): void => {
    unsay?.();
    unsay = deps.say(text);
  };
  const quiet = (): void => {
    unsay?.();
    unsay = null;
  };
  const palette = createGroundPalette(words, grounds, {
    pick: (ground) => choose({ ground }),
    play: playOf,
    // A search for water finds its tool.
    waterTool: waters.length === 0 ? null : { names: waters, open: () => choose({ tool: 'water' }) },
    leave: () => tools.focus(options.tool),
  });
  const tints = createTintPalette(words, {
    pick: (tint) => choose({ tint }),
    showOn: (material) => showTintsOn(material),
  });
  /** The grounds a tool paints: the ones the tint swatches can be shown on. */
  const painted: ReadonlySet<string> = new Set([...grounds, ...waters]);
  /** The map's painted grounds from the commonest, counted when „Barwa” is taken up. */
  let commonGrounds = paintedByCount();
  /** Show the tint swatches on `material`: the author's choice alone, never the pointer's place. */
  let tintsShownOn = commonGrounds[0] ?? grounds[0] ?? '';
  function showTintsOn(material: string): void {
    if (!painted.has(material)) return;
    tintsShownOn = material;
    tints.showOn(material, commonGrounds);
  }
  showTintsOn(tintsShownOn);
  void Promise.all([deps.swatches, deps.tintTable]).then(([swatches, table]) => {
    palette.setSwatches(swatches);
    waterKind.setSwatches(swatches);
    tints.setSwatches(swatches);
    tintTable = table;
    tints.setTable(table);
    // „Barwa” arms on a tint, so its first stroke paints.
    if (options.tint === NO_TINT && recentTints.length === 0) {
      options = { ...options, tint: tints.first() };
      show();
    }
  });
  function paintedByCount(): readonly string[] {
    const counts = new Uint32Array(terrain.names.materials.length);
    for (const material of terrain.lanes.materials) counts[material] = (counts[material] ?? 0) + 1;
    return terrain.names.materials
      .map((name, material) => ({ name, count: counts[material] ?? 0 }))
      .filter(({ name, count }) => count > 0 && painted.has(name))
      .sort((a, b) => b.count - a.count)
      .map(({ name }) => name);
  }

  const waterKind = createWaterKinds(words, waters, playOf, (water) => choose({ water }));

  const roadMode = createSegmented(['lay', 'remove'] as const, words.road.mode, (road) => choose({ road }));
  const syncRoadKeys = walkStripWithArrows(roadMode.element);
  const roadWidth = createSlider(words.road.width, words.road.widthTip, { ...ROAD_WIDTH, step: 1 }, (value) =>
    choose({ roadWidth: value }),
  );
  const roadNote = element('p', 'editor-note');
  write(roadNote, words.road.note);
  const roadLegend = element('ul', 'editor-terrain__legend');
  for (const [look, text] of [
    ['laid', words.road.legendLaid],
    ['waiting', formatMessage(words.road.legendWaiting, { blockers: roadBlockersText(words.road, null) })],
  ] as const) {
    const line = element('li', `editor-terrain__legend-${look}`);
    write(line, text);
    roadLegend.append(line);
  }
  const roadBox = element('div', 'editor-terrain__section');
  roadBox.append(row(words.road.mode, roadMode.element), roadWidth.element, roadNote, roadLegend);

  const lift = createSegmented(['raise', 'lower'] as const, words.lift.label, (next) =>
    choose({ lift: next }),
  );
  const syncLiftKeys = walkStripWithArrows(lift.element);
  const liftRow = row(words.lift.label, lift.element);
  setTip(liftRow, words.lift.tip);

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

  const smoothTarget = createSegmented(SMOOTH_TARGETS, words.smooth.label, (next) =>
    choose({ smoothTarget: next }),
  );
  const syncSmoothKeys = walkStripWithArrows(smoothTarget.element);
  const smoothRow = row(words.smooth.label, smoothTarget.element);
  setTip(smoothRow, words.smooth.tip);
  /** The noise strokes begun, which seeds each its own patterns. */
  let noiseStrokes = 0;

  const size = createSlider(words.size, words.sizeTip, BRUSH_SIZE, (value) => choose({ size: value }));
  const shape = createSegmented(['circle', 'square'] as const, words.shape, (next) =>
    choose({ shape: next }),
  );
  const syncShapeKeys = walkStripWithArrows(shape.element);
  const brushBox = element('div', 'editor-terrain__section');
  brushBox.append(size.element, row(words.shape, shape.element));
  // A switch takes Enter: Space grabs the map.
  const switchTip = (tip: string): string => formatMessage(words.toolTip, { tip, key: ENTER_KEY });
  const protect = createSwitch(words.protect, switchTip(words.protectTip), (next) =>
    choose({ protect: next }),
  );
  const protectRow = row(words.protect, protect.element);
  const landOnly = createSwitch(words.tint.landOnly, switchTip(words.tint.landOnlyTip), (next) =>
    choose({ landOnly: next }),
  );
  const landOnlyRow = row(words.tint.landOnly, landOnly.element);
  setTip(landOnlyRow, switchTip(words.tint.landOnlyTip));

  const weather = createWeatherTool({
    words,
    shell: deps.words.shell,
    model,
    scope,
    history,
    map: {
      canvas: map.canvas,
      nodeAt: (x, y) => map.nodeAt(x, y),
      spaceGrabs: () => map.spaceGrabs(),
      zoom: () => map.zoom(),
      reveal: (box) => map.reveal(box),
      showPlace: map.showPlace,
      show: (view) => map.weather(view),
    },
    draws: () => open && options.tool === 'weather' && !map.armed() && !deps.busy(),
    leave: () => tools.focus(options.tool),
    say: (text) => say(text),
    quiet,
  });
  const fix = createFixTool({
    words,
    shell: deps.words.shell,
    model,
    scope,
    history,
    rules,
    pictures: createCellPictures(deps.groundArt),
    map: {
      canvas: map.canvas,
      cellAt: (x, y) => map.cellAt(x, y),
      active: () => open && options.tool === 'fix' && !map.armed() && !deps.busy(),
      outline: (view) => map.cells(view),
      showPlace: map.showPlace,
    },
    say: (text) => say(text),
    quiet,
    leave: () => tools.focus(options.tool),
  });

  const region = createRegionTool({
    words: deps.words.terrain,
    shell: deps.words.shell,
    model,
    scope,
    history,
    rules,
    isHeadquarters: deps.isHeadquarters,
    clipboard: deps.clipboard,
    swatches: deps.swatches,
    choices: {
      grounds,
      play: playOf,
      recent: () => recent,
      ground: () => options.ground,
      height: () => options.height,
      protect: () => options.protect,
      // A fill paints with its ground as a stroke does, so the ground leads „Ostatnie”.
      choose: (next) => {
        if (next.ground !== undefined) recent = withRecent(recent, next.ground);
        choose(next);
      },
    },
    hold: deps.hold,
    home: () => root.focus({ preventScroll: true }),
    map: {
      canvas: map.canvas,
      nodeAt: (x, y) => map.nodeAt(x, y),
      spaceGrabs: () => map.spaceGrabs(),
      show: (view) => map.region(view),
    },
    chosen: () => open && options.tool === 'select' && !map.armed() && !deps.busy(),
    scale: deps.scale,
    say: (text) => say(text),
    quiet,
    moused: () => {
      if (open) map.setMouse(mouseOf());
    },
  });

  const pointerNote = element('p', 'editor-note');
  write(pointerNote, words.tools.pointer.note);
  const sections: readonly { readonly node: HTMLElement; readonly tools: readonly ToolId[] }[] = [
    { node: pointerNote, tools: ['pointer'] },
    { node: palette.element, tools: ['ground'] },
    { node: waterKind.element, tools: ['water'] },
    { node: tints.element, tools: ['tint'] },
    { node: landOnlyRow, tools: ['tint'] },
    { node: roadBox, tools: ['road'] },
    { node: liftRow, tools: ['height'] },
    { node: strength.element, tools: ['height', 'smooth', 'noise'] },
    { node: heightBox, tools: ['level'] },
    { node: smoothRow, tools: ['smooth'] },
    { node: brushBox, tools: BRUSH_TOOLS },
    { node: protectRow, tools: ['ground', 'water', 'height', 'smooth', 'noise', 'level'] },
    { node: weather.panel, tools: ['weather'] },
    { node: fix.panel, tools: ['fix'] },
    { node: region.panel, tools: ['select'] },
  ];
  root.append(tools.element, title, ...sections.map((section) => section.node));

  /** What the tool does with the mouse, as the status bar says it. */
  const mouseOf = (): ToolMouse => {
    const { tool } = options;
    if (tool === 'pointer') return { left: words.tools.pointer.mouse, keys: [] };
    const brushSize: ToolHint = {
      inputs: [{ key: SMALLER_KEY }, { joint: '/' }, { key: LARGER_KEY }],
      does: tool === 'road' ? words.mouse.roadWidth : words.mouse.brushSize,
    };
    if (tool === 'road') {
      const does = (mode: RoadMode): string =>
        mode === 'lay' ? words.tools.road.mouse : words.mouse.removeRoad;
      return {
        left: does(roadModeOf(options, 'main')),
        right: does(roadModeOf(options, 'opposite')),
        keys: [brushSize],
      };
    }
    if (tool === 'weather') {
      const onArea: ToolHint = { inputs: [{ mouse: 'left' }], does: words.mouse.onArea };
      const cancel: ToolHint = {
        inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }],
        does: words.mouse.cancels,
      };
      return { left: words.tools.weather.mouse, keys: [onArea, cancel] };
    }
    if (tool === 'select') {
      const mode = region.mode();
      const back =
        mode === 'paste'
          ? words.mouse.endPaste
          : mode === 'move'
            ? words.mouse.cancelMove
            : region.selected()
              ? words.mouse.deselect
              : null;
      const left =
        mode === 'paste' ? words.mouse.paste : mode === 'move' ? words.mouse.drop : words.tools.select.mouse;
      const keys: ToolHint[] =
        back === null
          ? []
          : [{ inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }], does: back }];
      return { left, keys };
    }
    if (tool === 'fix') {
      const drop: ToolHint = {
        inputs: [{ key: words.mouse.rightButton }, { joint: '/' }, { key: ESC_KEY }],
        does: words.mouse.dropCell,
      };
      return { left: words.tools.fix.mouse, keys: [drop] };
    }
    const picks = TOOL_PICKS[tool];
    const pick: ToolHint = {
      inputs: [{ key: ALT_KEY }, { joint: '+' }, { mouse: 'left' }],
      does:
        picks === 'ground'
          ? words.mouse.pickGround
          : picks === 'tint'
            ? words.mouse.pickTint
            : words.mouse.pickHeight,
    };
    if (tool === 'height')
      return {
        left: words.lift.mouse[liftOf(options, 'main')],
        right: words.lift.mouse[liftOf(options, 'opposite')],
        keys: [pick, brushSize],
      };
    const left = tool === 'tint' && options.tint === NO_TINT ? untintHint() : words.tools[tool].mouse;
    return { left, keys: [pick, brushSize] };
  };

  /** „Bez barwy” takes a tint off, or says the cell under the pointer has none. */
  const untintHint = (): string => {
    if (hovered === null) return words.mouse.untint;
    const at = vertexOf(hovered);
    return terrain.lanes.tints[at.row * terrain.width + at.column] === NO_TINT
      ? words.mouse.noTintHere
      : words.mouse.untint;
  };

  const drawOutline = (): void => {
    const { tool } = options;
    // „Popraw pole” outlines whole cells, „Zaznacz” draws its own marks.
    const at =
      open && !map.armed() && tool !== 'pointer' && tool !== 'weather' && tool !== 'fix' && tool !== 'select'
        ? hovered
        : null;
    // „Droga” outlines the hexes its stamp covers, a brush its ring round the vertex nearest the pointer.
    if (at !== null && tool === 'road') {
      const { nodes } = roadFootprint(options.roadWidth, terrain.width, terrain.height).stamp(at.col, at.row);
      const nodeWidth = HALF_CELLS_PER_CELL * terrain.width;
      map.outlineNodes(
        Array.from(nodes, (node) => ({ hx: node % nodeWidth, hy: Math.floor(node / nodeWidth) })),
      );
      return;
    }
    const centre = at === null ? null : nodeOfVertex(vertexOf(at));
    map.outline(
      centre === null ? null : { hx: centre.col, hy: centre.row },
      brushOutlineShape(brushOf(options)),
    );
  };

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
    tints.show(options.tint, recentTints);
    waterKind.show(options.water);
    roadMode.update({ lay: { label: words.road.lay }, remove: { label: words.road.remove } }, options.road);
    syncRoadKeys();
    lift.update({ raise: { label: words.lift.raise }, lower: { label: words.lift.lower } }, options.lift);
    syncLiftKeys();
    roadWidth.show(options.roadWidth);
    strength.show(options.strength);
    smoothTarget.update(
      { mean: { label: words.smooth.mean }, plane: { label: words.smooth.plane } },
      options.smoothTarget,
    );
    syncSmoothKeys();
    height.show(options.height);
    exactHeight.show(options.height);
    size.show(options.size);
    shape.update({ circle: { label: words.circle }, square: { label: words.square } }, options.shape);
    syncShapeKeys();
    protect.update(options.protect, true);
    landOnly.update(options.landOnly, true);
    weather.setShown(open && tool === 'weather');
    fix.setShown(open && tool === 'fix');
    region.setShown(open && tool === 'select');
    map.roads(open && tool === 'road');
    if (open) {
      map.setMouse(mouseOf());
      map.tool(tool === 'pointer' ? null : words.tools[tool].name);
    }
    drawOutline();
  };

  /** Take a choice of the author's: the refusal of the last pick goes with it. */
  function choose(next: Partial<TerrainOptions>): void {
    // A stroke keeps the tool and the brush it began with.
    if (stroking) return;
    const before = options;
    options = { ...options, ...next };
    // The grounds painted since „Barwa” was last held join the ones it offers.
    if (options.tool === 'tint' && before.tool !== 'tint') {
      commonGrounds = paintedByCount();
      showTintsOn(tintsShownOn);
    }
    if (before.size !== options.size || before.shape !== options.shape)
      footprint = brushFootprint(brushOf(options), terrain.width, terrain.height);
    quiet();
    show();
  }

  /** Alt + click: take from the vertex the ground the hex line names there, its tint with that ground
   *  to show the swatches on, or its height. */
  const pick = (node: Tile): void => {
    const { tool } = options;
    if (!isBrushTool(tool)) {
      if (tool === 'road') say(words.road.noPick);
      return;
    }
    const at = vertexOf(node);
    const cell = at.row * terrain.width + at.column;
    const material =
      map.materialAt({ col: 2 * at.column + (at.row & 1), row: 2 * at.row }) ??
      terrain.names.materials[terrain.lanes.materials[cell] ?? 0] ??
      '';
    if (TOOL_PICKS[tool] === 'height') {
      choose({ height: terrain.lanes.elevation[cell] ?? options.height });
      return;
    }
    if (TOOL_PICKS[tool] === 'tint') {
      const entry =
        tintTable === null ? NO_TINT : swatchEntryOf(tintTable, terrain.lanes.tints[cell] ?? NO_TINT);
      showTintsOn(material);
      // A cell without a tint gives its ground alone: the tint the author holds stays.
      if (entry === NO_TINT) say(words.tint.noTint);
      else choose({ tint: entry });
      return;
    }
    const paintedBy = rules.materials[rules.rankOf(material)]?.tool ?? null;
    if (paintedBy === 'ground') choose({ tool: 'ground', ground: material });
    else if (paintedBy === 'water') choose({ tool: 'water', water: material });
    else say(formatMessage(words.unpaintable, { ground: groundName(words, material) }));
  };

  /** The road stroke in progress, whose skipped water nodes its end tells of. */
  let road: RoadStroke | null = null;
  const beginStroke = (button: StrokeButton): OpenStroke | null => {
    quiet();
    tintedSome = false;
    const { tool } = options;
    // „Popraw pole” chooses the cell under the pointer, the last one a drag reaches.
    if (tool === 'fix') {
      const before = fix.choice;
      return {
        stroke: { end: () => {}, cancel: () => fix.back(before) },
        stamp: (at) => fix.choose(at),
        along: () => [],
        reachesPointer: true,
        repeatMs: null,
      };
    }
    if (tool === 'road') {
      const stroke = beginRoadStroke(
        model,
        history,
        scope.subMap,
        rules,
        roadModeOf(options, button),
        strokeName(options, 'road', words, button),
      );
      const stamps = roadFootprint(options.roadWidth, terrain.width, terrain.height);
      const bounds = nodeBounds(terrain);
      road = stroke;
      return {
        stroke,
        stamp: (at) => stroke.stamp(stamps.stamp(at.column, at.row)),
        // Node by node, so a road one node wide stays joined on a slant.
        along: (from, to) => nodesAlong(from, to, bounds),
        reachesPointer: true,
        repeatMs: null,
      };
    }
    if (!isBrushTool(tool)) throw new Error(`terrain stage: ${tool} paints with no brush`);
    const painted = tool === 'ground' ? options.ground : tool === 'water' ? options.water : null;
    if (painted !== null && !groundFits(scope.terrain, rules, painted)) {
      say(words.region.refusals.names);
      return null;
    }
    if (tool === 'ground') recent = withRecent(recent, options.ground);
    if (tool === 'tint' && options.tint !== NO_TINT) recentTints = withRecentTint(recentTints, options.tint);
    if (tool === 'noise') noiseStrokes++;
    const stroke = beginBrushStroke(
      model,
      history,
      scope.subMap,
      rules,
      brushToolOf(options, tool, button, { seed: noiseStrokes, clock: () => performance.now() }),
      { protectHandPicked: options.protect },
      strokeName(options, tool, words, button),
    );
    const stamps = footprint;
    const adds = ADDING_TOOLS.has(tool);
    const spacing = stampSpacing(options.size);
    return {
      stroke,
      stamp: (at) => stroke.stamp(stamps.stamp(at.column, at.row)),
      along: (from, to) => stampsAlong(from, to, spacing),
      reachesPointer: !adds,
      repeatMs: adds ? STAMP_REPEAT_MS : null,
    };
  };

  /** What a road stroke left without a road the game lays: the water and rock it skipped, and the
   *  nodes it laid under a tree, a rock or the map's frame, which wait until they are free. */
  const sayRoadLeft = (ended: RoadStroke): void => {
    const nodeWidth = HALF_CELLS_PER_CELL * terrain.width;
    const blockers = new Map<RoadBlocker, number>();
    for (const node of ended.laid) {
      const blocker = map.roadBlocker({ col: node % nodeWidth, row: Math.floor(node / nodeWidth) });
      if (blocker !== null) blockers.set(blocker, (blockers.get(blocker) ?? 0) + 1);
    }
    const waiting = [...blockers.values()].reduce((sum, count) => sum + count, 0);
    const parts = [
      ...(ended.skipped > 0 ? [words.road.skipped] : []),
      ...(waiting > 0
        ? [
            formatMessage(pluralForm(waiting, words.road.waiting, bcp47Tag()), {
              count: waiting,
              blockers: roadBlockersText(words.road, blockers),
            }),
          ]
        : []),
    ];
    if (parts.length > 0) say(joinSentences(deps.words.shell, parts));
  };

  const input = createBrushInput({
    canvas: map.canvas,
    // „Droga” stamps on the nodes of the lattice, „Popraw pole” on the cell under the pointer, every
    // other brush on the vertices of the cells.
    vertexAt(clientX, clientY) {
      if (options.tool === 'fix') return map.cellAt(clientX, clientY);
      const node = map.nodeAt(clientX, clientY);
      if (node === null) return null;
      return options.tool === 'road' ? { column: node.col, row: node.row } : vertexOf(node);
    },
    spaceGrabs: () => map.spaceGrabs(),
    // The right button paints the opposite of „Wysokość” and „Droga”; the other tools have none.
    paints: (button) =>
      open &&
      options.tool !== 'pointer' &&
      options.tool !== 'weather' &&
      options.tool !== 'select' &&
      (button === 'main' || options.tool === 'height' || options.tool === 'road') &&
      !map.armed() &&
      !deps.busy(),
    pick(at) {
      if (options.tool === 'fix') fix.choose(at);
      else pick(options.tool === 'road' ? { col: at.column, row: at.row } : nodeOfVertex(at));
    },
    begin: beginStroke,
    stroking(state) {
      stroking = state === 'began';
      if (stroking) return;
      changed = null;
      const ended = road;
      road = null;
      if (state === 'cancelled' && options.tool !== 'fix') say(words.strokeCancelled);
      else if (ended !== null) sayRoadLeft(ended);
      else if (options.tool === 'tint' && options.landOnly && !tintedSome) say(words.tint.nothingTinted);
      show();
    },
  });

  /** Whether the tool has a size to step: a brush's, or the road's width. */
  const sized = (): boolean => isBrushTool(options.tool) || options.tool === 'road';

  keepKeyboardOnPanel(map.canvas, root, () => open && !map.armed() && !deps.busy(), lifetime.signal);

  window.addEventListener(
    'keydown',
    (event) => {
      if (!open || event.isComposing || event.altKey) return;
      if (isFieldKey(event) || deps.busy() || map.armed()) return;
      // A dialog of the stage keeps its keys: a letter on its controls chooses no tool.
      if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
      // Ctrl + V from any tool picks „Zaznacz” and pastes.
      if (event.ctrlKey || event.metaKey) {
        if (letterOf(event) !== PASTE_LETTER || event.shiftKey || options.tool === 'select') return;
        event.preventDefault();
        choose({ tool: 'select' });
        region.paste();
        return;
      }
      const step = brushStepOf(event);
      if (step !== null && sized()) {
        event.preventDefault();
        choose(steppedSize(options, step));
        return;
      }
      // A held letter chooses its tool once.
      if (event.shiftKey || event.repeat) return;
      const letter = letterOf(event);
      const tool = TOOL_IDS.find((id) => TOOL_LETTERS[id] === letter);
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
      if (!next) map.tool(null);
      show();
    },
    hover(node) {
      if (node?.col === hovered?.col && node?.row === hovered?.row) return;
      hovered = node;
      drawOutline();
      // The camera moved the map under a still pointer.
      fix.follow();
      if (node !== null && open && options.tool === 'tint' && options.tint === NO_TINT)
        map.setMouse(mouseOf());
    },
    armedChanged() {
      drawOutline();
      fix.follow();
    },
    travelled() {
      weather.travelled();
      const box = changed;
      changed = null;
      if (box !== null) map.reveal(box);
    },
    pointing: () => options.tool === 'pointer',
    putDown() {
      if (options.tool === 'pointer' || stroking) return false;
      choose({ tool: 'pointer' });
      return true;
    },
    brushed: () => open && sized(),
    resizeBrush: (direction) => choose(steppedSize(options, direction)),
    framed() {
      const cells = options.tool === 'select' ? region.selection() : null;
      if (cells === null) return null;
      // A cell's vertex stands on node `(2c + (r & 1), 2r)`: the box reaches the odd rows' half step.
      return {
        x0: HALF_CELLS_PER_CELL * cells.minCol,
        x1: HALF_CELLS_PER_CELL * cells.maxCol + 1,
        y0: HALF_CELLS_PER_CELL * cells.minRow,
        y1: HALF_CELLS_PER_CELL * cells.maxRow,
      };
    },
    dispose() {
      lifetime.abort();
      input.dispose();
      weather.dispose();
      fix.dispose();
      region.dispose();
      stopListening();
    },
  };
}

/** The node a cell's vertex stands on. */
function nodeOfVertex({ column, row }: Vertex): Tile {
  return { col: HALF_CELLS_PER_CELL * column + (row & 1), row: HALF_CELLS_PER_CELL * row };
}

/** A named control on one line. */
function row(label: string, control: HTMLElement): HTMLElement {
  const line = element('div', 'editor-terrain__row');
  const caption = element('span', '');
  write(caption, label);
  line.append(caption, control);
  return line;
}
