import { HALF_CELLS_PER_CELL, type MapNode, NEUTRAL_TINT } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { IN_SET, type MapModel, type MapScopeModel, NO_ROAD_KIND } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  type Cell,
  type GroundRules,
  type RegionClipboard,
  roadFootprint,
} from '@open-northland/editor/terrain';
import { formatMessage } from '@open-northland/i18n';
import { cellNode } from '@open-northland/render/data';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { Tile } from '@open-northland/world-view/picking';
import { brushOutlineShape, type OutlineShape } from '../../brush/outline.js';
import { type Vertex, vertexOfNode } from '../../brush/path.js';
import { noteLine } from '../../controls/note.js';
import { withRecent } from '../../controls/recent.js';
import type { ToastActions } from '../../controls/toast.js';
import { createToolCard } from '../../controls/tool-card/card.js';
import type { EditorMessages } from '../../i18n/index.js';
import { joinedRange, type NodeRange } from '../../layers/range.js';
import { groundName } from '../../reading/grounds.js';
import { keepKeyboardOnPanel } from '../../shell/frame/panel-keyboard.js';
import { type BannerPick, focusBack, type MapPick } from '../../shell/map/armed.js';
import type { ShowPlace } from '../../shell/map/show-on-map.js';
import type { ToolMouse } from '../../shell/status/mouse-line.js';
import { createTintPalette, sampleGrounds } from '../../tints/tint-palette.js';
import type { GroundArt } from '../../view/ground-art.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import type { CellOutlineView } from './cell-outline.js';
import { createTerrainControls } from './controls.js';
import { cellBoxNodes } from './fix/cell-corners.js';
import { createCellPictures } from './fix/cell-picture.js';
import { createFixTool } from './fix/fix-tool.js';
import { type GroundPlay, groundPlayText } from './ground-play.js';
import { listenStageKeys } from './keys.js';
import { toolMouse } from './mouse.js';
import { brushOf, materialsOf, openingOptions, steppedSize, type TerrainOptions } from './options.js';
import { createGroundPalette, groupedGrounds } from './palette.js';
import type { RegionOverlayView } from './region/region-overlay.js';
import { createRegionTool, type RegionToolDeps } from './region/region-tool.js';
import type { RoadBlocker } from './road-blockers.js';
import { createStrokes } from './strokes.js';
import { createToolGrid } from './tool-grid.js';
import { BRUSH_TOOLS, isBrushTool, TOOL_PICKS, type ToolId } from './tools.js';
import { createWaterKinds, orderedWaters } from './water-kinds.js';
import { createWeatherTool } from './weather/weather-tool.js';
import type { WeatherOutlineView } from './weather-outline.js';
import './terrain.css';

/** The tools „Próbnik” serves: those whose Alt + click takes a ground or a tint. */
const SAMPLED_TOOLS: ReadonlySet<ToolId> = new Set(['ground', 'water', 'tint']);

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
  outline(at: MapNode | null, shape: OutlineShape): void;
  /** Outline the hexes of `nodes`, which a road's stamp covers. */
  outlineNodes(nodes: readonly MapNode[]): void;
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
  /** End the armed pick as cancelled. */
  cancel(): void;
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

/** Whether the stage is open and its map free: no pick armed, no popover or dialog holding the keys. */
export type MapFree = () => boolean;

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
  /** The game's vertex colour table, whose colours „Barwa” offers; empty when the content has none. */
  readonly tintPalette: readonly number[];
  /** The pages the map's ground is drawn from, which „Popraw pole” pictures its variants with; null
   *  under a ground the content's pages do not draw. */
  readonly groundArt: GroundArt | null;
  readonly map: TerrainMap;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  /** Say a passing note by the status bar; the function returned takes it down while it still shows. */
  readonly say: (text: string, actions?: ToastActions) => () => void;
  /** Whether a placed building's house record is a headquarters, which a seat's start is. */
  readonly isHeadquarters: HeadquartersTest;
  /** The session's copied region. */
  readonly clipboard: RegionClipboard;
  /** The author's saved fragments, and what reads and makes one. */
  readonly fragments: RegionToolDeps['fragments'];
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
  let open = false;
  let hovered: Tile | null = null;
  /** The nodes the model changed since the stage last looked, which an undo brings into view. */
  let changed: NodeRange | null = null;
  const stopListening = model.listen((change) => {
    if (change.subMap !== scope.subMap) return;
    if (change.kind === 'cells') {
      changed = joinedRange(changed, cellBoxNodes(change.box, terrain));
    } else if (change.kind === 'nodes' && change.lane === 'roads') {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      changed = joinedRange(changed, { x0: minHx, x1: maxHx, y0: minHy, y1: maxHy });
    }
  });

  /** Whether the map waits for a pick of this stage's own, which belongs to the tool it was armed under. */
  let armedHere = false;
  /** Arm the map for a pick of the stage's own, which a change of tool cancels. */
  const armHere = (pick: BannerPick): void => {
    const { enter } = pick;
    map.arm({
      ...pick,
      picked: (at, size, press) => {
        armedHere = false;
        pick.picked(at, size, press);
      },
      ...(enter === undefined
        ? {}
        : {
            enter: (at: Tile) => {
              armedHere = false;
              enter(at);
            },
          }),
      cancelled: () => {
        armedHere = false;
        pick.cancelled();
      },
    });
    armedHere = true;
  };

  // ---------- the panel ----------
  const root = element('div', 'editor-stage__body editor-terrain');
  const tools = createToolGrid(words, (tool) => choose({ tool }));
  /** „Próbnik”: the next click on the map takes what Alt + click takes there. */
  const sampler = button('on-button editor-terrain__sampler');
  write(sampler, words.sampler.name);
  const sample = (at: Tile): void => {
    pick(at);
    focusBack(sampler);
  };
  sampler.addEventListener('click', () => {
    const tint = options.tool === 'tint';
    armHere({
      purpose: tint ? words.sampler.pickingTint : words.sampler.pickingGround,
      mouse: tint ? words.mouse.pickTint : words.mouse.pickGround,
      drag: null,
      stays: false,
      picked: (at) => sample(at),
      enter: (at) => sample(at),
      cancelled: () => focusBack(sampler),
    });
  });
  /** Takes down the note of the last pick the map refused. */
  let unsay: (() => void) | null = null;
  const say = (text: string, actions?: ToastActions): void => {
    unsay?.();
    unsay = deps.say(text, actions);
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
    tints.showOn(material, sampleGrounds(commonGrounds, [...painted]));
  }
  showTintsOn(tintsShownOn);
  tints.setTable(deps.tintPalette);
  // „Barwa” arms on a tint, so its first stroke paints.
  options = { ...options, tint: tints.first() };
  void deps.swatches.then((swatches) => {
    palette.setSwatches(swatches);
    waterKind.setSwatches(swatches);
    tints.setSwatches(swatches);
  });
  function paintedByCount(): readonly string[] {
    const counts = new Uint32Array(terrain.names.materials.length);
    const { materials } = terrain.lanes;
    // Indexed: a typed array's iterator allocates a result per cell wherever the loop is not optimised.
    for (let cell = 0; cell < materials.length; cell++) {
      const material = materials[cell] ?? 0;
      counts[material] = (counts[material] ?? 0) + 1;
    }
    return terrain.names.materials
      .map((name, material) => ({ name, count: counts[material] ?? 0 }))
      .filter(({ name, count }) => count > 0 && painted.has(name))
      .sort((a, b) => b.count - a.count)
      .map(({ name }) => name);
  }

  const waterKind = createWaterKinds(words, waters, playOf, (water) => choose({ water }));

  const vertexOf = (node: Tile): Vertex => vertexOfNode(node.col, node.row, terrain.width, terrain.height);
  const controls = createTerrainControls({
    words,
    brush: deps.words.shell.brush,
    arm: armHere,
    heightAt: (node) => {
      const at = vertexOf(node);
      return terrain.lanes.elevation[at.row * terrain.width + at.column];
    },
    options: () => options,
    choose: (next) => choose(next),
    roadKinds: rules.roadKinds,
  });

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
    fragments: deps.fragments,
    slots: deps.words.rules.slots,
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
    say,
    quiet,
    moused: () => {
      if (open) map.setMouse(mouseOf());
    },
  });

  const pointerNote = noteLine(words.tools.pointer.note);
  const sections: readonly { readonly node: HTMLElement; readonly tools: readonly ToolId[] }[] = [
    { node: pointerNote, tools: ['pointer'] },
    { node: palette.element, tools: ['ground'] },
    { node: waterKind.element, tools: ['water'] },
    { node: tints.element, tools: ['tint'] },
    { node: controls.road, tools: ['road'] },
    { node: controls.lift, tools: ['height'] },
    { node: controls.height, tools: ['level'] },
    { node: controls.smooth, tools: ['smooth'] },
    { node: weather.panel, tools: ['weather'] },
    { node: fix.panel, tools: ['fix'] },
    { node: region.panel, tools: ['select'] },
  ];
  const brushRows: typeof sections = [
    { node: controls.brushSize, tools: BRUSH_TOOLS },
    { node: controls.brushShape, tools: BRUSH_TOOLS },
    { node: controls.strength, tools: ['height', 'smooth', 'noise'] },
  ];
  const limits: typeof sections = [
    { node: controls.landOnly, tools: ['tint'] },
    { node: controls.protect, tools: ['ground', 'water', 'height', 'smooth', 'noise', 'level'] },
  ];
  const rows = [...sections, ...brushRows, ...limits];
  // The tool's own choices, then its brush, then where the brush may act: the order every stage keeps.
  const card = createToolCard(
    [
      {
        id: 'own',
        caption: null,
        parts: sections.map((section) => section.node),
        fills: [palette.element, tints.element],
      },
      { id: 'brush', caption: words.card.brush, parts: brushRows.map((row) => row.node) },
      { id: 'where', caption: words.card.where, parts: limits.map((row) => row.node) },
    ],
    deps.words.shell.toolCard,
    { signal: lifetime.signal, keyboardBack: () => root.focus({ preventScroll: true }) },
  );
  card.aside.append(sampler);
  root.append(tools.element, card.element);

  /** What the tool does with the mouse, as the status bar says it. */
  const mouseOf = (): ToolMouse =>
    toolMouse(words, options, region, () => {
      if (hovered === null) return null;
      const at = vertexOf(hovered);
      return terrain.lanes.tints[at.row * terrain.width + at.column] ?? null;
    });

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
    card.name({ title: words.tools[tool].name, kind: null });
    setTip(sampler, tool === 'tint' ? words.sampler.tintTip : words.sampler.groundTip);
    // A control that leaves with its tool hands the keyboard to the tool's tile.
    const held = document.activeElement;
    const sampled = SAMPLED_TOOLS.has(tool);
    if (!sampled && held === sampler) tools.focus(tool);
    setHidden(sampler, !sampled);
    for (const row of rows) {
      const hides = !row.tools.includes(tool);
      if (hides && held instanceof HTMLElement && row.node.contains(held)) tools.focus(tool);
      setHidden(row.node, hides);
    }
    card.lay();
    palette.show(options.ground, recent);
    tints.show(options.tint, recentTints);
    waterKind.show(options.water);
    controls.show(options);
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
    if (strokes.stroking()) return;
    const before = options;
    options = { ...options, ...next };
    // A pick armed for one tool would act for the next one, under a banner about the first.
    if (options.tool !== before.tool && armedHere) map.cancel();
    // The grounds painted since „Barwa” was last held join the ones it offers.
    if (options.tool === 'tint' && before.tool !== 'tint') {
      commonGrounds = paintedByCount();
      showTintsOn(tintsShownOn);
    }
    quiet();
    show();
  }

  /** Alt + click under „Droga”: take the road kind of `node`, which the picker shows; a kind the content
   *  lacks draws as stone, so it picks stone. */
  const pickRoadKind = (node: Tile): void => {
    const at = node.row * HALF_CELLS_PER_CELL * terrain.width + node.col;
    if (terrain.lanes.roads[at] !== IN_SET) {
      say(words.road.noPick);
      return;
    }
    const kind = terrain.lanes.roadKind[at] ?? NO_ROAD_KIND;
    const name = kind === NO_ROAD_KIND ? undefined : terrain.names.roadKinds[kind];
    choose({ roadKind: name !== undefined && rules.roadKinds.includes(name) ? name : null });
  };

  /** Alt + click: take from the vertex the ground the hex line names there, its tint with that ground
   *  to show the swatches on, or its height; under „Droga”, the road kind of the node. */
  const pick = (node: Tile): void => {
    const { tool } = options;
    if (tool === 'road') pickRoadKind(node);
    if (!isBrushTool(tool)) return;
    const at = vertexOf(node);
    const cell = at.row * terrain.width + at.column;
    const material =
      map.materialAt(nodeOfVertex(at)) ?? terrain.names.materials[terrain.lanes.materials[cell] ?? 0] ?? '';
    if (TOOL_PICKS[tool] === 'height') {
      choose({ height: terrain.lanes.elevation[cell] ?? options.height });
      return;
    }
    if (TOOL_PICKS[tool] === 'tint') {
      const colour = terrain.lanes.tints[cell] ?? NEUTRAL_TINT;
      showTintsOn(material);
      // A cell without a tint gives its ground alone: the tint the author holds stays.
      if (colour === NEUTRAL_TINT) say(words.tint.noTint);
      else choose({ tint: colour });
      return;
    }
    const paintedBy = rules.materials[rules.rankOf(material)]?.tool ?? null;
    if (paintedBy === 'ground') choose({ tool: 'ground', ground: material });
    else if (paintedBy === 'water') choose({ tool: 'water', water: material });
    else say(formatMessage(words.unpaintable, { ground: groundName(words, material) }));
  };

  const free: MapFree = () => open && !map.armed() && !deps.busy();
  const strokes = createStrokes({
    words: deps.words,
    model,
    scope,
    history,
    rules,
    map,
    options: () => options,
    fix,
    free,
    vertexOf,
    pick(at) {
      if (options.tool === 'fix') fix.choose(at);
      else pick(options.tool === 'road' ? { col: at.column, row: at.row } : nodeOfVertex(at));
    },
    say: (text) => say(text),
    quiet,
    began(tool) {
      if (tool === 'ground') recent = withRecent(recent, options.ground);
      if (tool === 'tint' && options.tint !== NEUTRAL_TINT)
        recentTints = withRecent(recentTints, options.tint);
    },
    ended() {
      changed = null;
      show();
    },
  });

  /** Whether the tool has a size to step: a brush's, or the road's width. */
  const sized = (): boolean => isBrushTool(options.tool) || options.tool === 'road';

  keepKeyboardOnPanel(map.canvas, root, free, 'hidden', lifetime.signal);
  listenStageKeys(
    {
      free,
      tool: () => options.tool,
      choose: (tool) => choose({ tool }),
      paste: () => region.paste(),
      sized,
      resize: (direction) => choose(steppedSize(options, direction)),
    },
    lifetime.signal,
  );

  show();
  return {
    element: root,
    shown(next) {
      if (open === next) return;
      open = next;
      if (!next) strokes.end();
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
      if (node !== null && open && options.tool === 'tint' && options.tint === NEUTRAL_TINT)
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
      if (options.tool === 'pointer' || strokes.stroking()) return false;
      choose({ tool: 'pointer' });
      return true;
    },
    brushed: () => open && sized(),
    resizeBrush: (direction) => choose(steppedSize(options, direction)),
    framed() {
      const cells = options.tool === 'select' ? region.selection() : null;
      return cells === null ? null : cellBoxNodes(cells, terrain);
    },
    dispose() {
      lifetime.abort();
      strokes.dispose();
      weather.dispose();
      fix.dispose();
      region.dispose();
      stopListening();
    },
  };
}

/** The node a cell's vertex stands on. */
function nodeOfVertex({ column, row }: Vertex): Tile {
  const [col, nodeRow] = cellNode(column, row);
  return { col, row: nodeRow };
}
