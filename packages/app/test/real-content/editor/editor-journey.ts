import { createHash } from 'node:crypto';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { lowerMapScript } from '@open-northland/content/map/loader';
import type { SubMapId } from '@open-northland/data';
import { type ContentSet, HALF_CELLS_PER_CELL, mapLobbySlots } from '@open-northland/data';
import { createHistory, type History } from '@open-northland/editor/history';
import {
  type CatalogueText,
  decodedTerrainOf,
  type EditorTerrain,
  editorTerrainOf,
  type MapModel,
  NO_OBJECT,
  type NodeBox,
  scopeOf,
} from '@open-northland/editor/model';
import {
  eraseObjects,
  type LandscapeKind,
  landscapeRefusal,
  placeLandscapeObject,
} from '@open-northland/editor/objects';
import {
  commitPlayersEdit,
  type HeadquartersTest,
  moveStart,
  type StartGround,
  startEdit,
  startOf,
} from '@open-northland/editor/players';
import { commitScriptEdit, setRule } from '@open-northland/editor/rules';
import {
  type BrushTool,
  beginBrushStroke,
  brushFootprint,
  type GroundRules,
} from '@open-northland/editor/terrain';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import type { DecodedTerrain, LoweredScript, MapDocuments } from '@open-northland/map-format';
import type { Simulation } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';

/**
 * The editor journey's scripted part: one edit per stage on a map the editor opened as a copy,
 * what the documents read back after its save may differ in, and the world a saved map plays. Every
 * number here is a test design value.
 */

/** Ticks a saved map's world runs before the journey calls it played. */
export const JOURNEY_TICKS = 100;
/** The maps whose edited copies play: the smallest, the largest, the scenario with the most rules, a
 *  skirmish and a mission with a sub-map. */
export const PLAYED_MAPS: readonly string[] = [
  'demo_mainmenu_10',
  'lowcypustyni2',
  'wonder-campaign_03_03',
  'magiczny_las',
  'saga-campaign_04_05',
];
/** The maps whose ground goes in from disk through the original-format entrance: the smallest, a
 *  skirmish and the largest. */
export const FROM_DISK_MAPS: readonly string[] = ['demo_mainmenu_10', 'magiczny_las', 'lowcypustyni2'];
/** The brush every stroke of the journey stamps once, at the scope's middle vertex. */
const BRUSH = { size: 5, shape: 'circle' } as const;
/** Cells round a stamp its upkeep may rewrite: the overlays of the triangles touching a covered vertex,
 *  the shade of the cells beside a moved height and the roughness of their nodes. */
const STAMP_REACH_CELLS = 3;
/** Cells each way from a stamp's centre that its edit may change: the brush's radius and that reach. */
const STAMP_BOX_CELLS = (BRUSH.size - 1) / 2 + STAMP_REACH_CELLS;
const RAISE: BrushTool = { kind: 'raise', strength: 3 };
/** The highest height a raise writes, which a vertex there already keeps. */
const RAISED_CAP = 250;
/** Two tint colours, not untinted: the stamp writes the first unless the middle
 *  cell holds it already. */
const TINT_COLOURS = [0x675e57, 0x968a79] as const;
/** Where the journey places a tree and starts its search for a free node: a share of the map each way. */
const TREE_AT = 0.25;
/** Rings of nodes searched round that place for one the tree stands on. */
const TREE_SEARCH_NODES = 24;
/** How far a start moves, in nodes: two cells east keeps every unit on a node of its own parity. */
const START_SHIFT = { hx: 4, hy: 0 } as const;
/** The name and the text the journey writes. */
const JOURNEY_LABEL = 'Reguła z podróży';
const JOURNEY_TEXT = 'Tekst z podróży';
const STEP: CatalogueText = { key: 'journey', params: {} };

/** What the editor reads of the content to make the journey's edits. */
export interface JourneyContent {
  readonly rules: GroundRules;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  readonly isHeadquarters: HeadquartersTest;
}

/** The edits the journey made, and so what the reopened documents may differ in. */
export interface JourneyEdits {
  /** Per scope, the boxes its terrain lanes may change in. */
  readonly terrain: ReadonlyMap<SubMapId | null, readonly NodeBox[]>;
  /** The stamps at the main map's middle: their cell, the material painted and the height before the
   *  raise. */
  readonly stamp: {
    readonly cell: number;
    readonly material: string;
    readonly height: number;
    readonly tint: number;
  };
  /** The ground stamp on the first sub-map: the sub-map, its middle cell and the material; null for a
   *  map without sub-maps. */
  readonly subStamp: { readonly subMap: SubMapId; readonly cell: number; readonly material: string } | null;
  /** The node a tree stands on now, and the node an object was taken off; null where none was. */
  readonly placed: number | null;
  readonly removed: number | null;
  /** The units the moved start took to other nodes. */
  readonly moved: ReadonlySet<string>;
  /** The rule renamed, and the text record written in the map's language. */
  readonly rule: string | null;
  readonly text: string | null;
}

/** The box of the nodes up to `cells` cells each way from the vertex `(column, row)`. */
function boxRound(column: number, row: number, cells: number): NodeBox {
  const hx = column * HALF_CELLS_PER_CELL + (row & 1);
  const hy = row * HALF_CELLS_PER_CELL;
  const nodes = cells * HALF_CELLS_PER_CELL;
  return { minHx: hx - nodes, maxHx: hx + nodes, minHy: hy - nodes, maxHy: hy + nodes };
}

/** The middle vertex of `terrain`. */
function middleOf(terrain: EditorTerrain): { column: number; row: number } {
  return { column: Math.floor(terrain.width / 2), row: Math.floor(terrain.height / 2) };
}

/** One stroke of `tool` on scope `subMap`, stamped once at its middle vertex. */
function stampMiddle(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  tool: BrushTool,
): void {
  const { terrain } = scopeOf(model, subMap);
  const { column, row } = middleOf(terrain);
  const stroke = beginBrushStroke(model, history, subMap, rules, tool, { protectHandPicked: true }, STEP);
  stroke.stamp(brushFootprint(BRUSH, terrain.width, terrain.height).stamp(column, row));
  stroke.end();
}

/** A ground material a brush paints that the middle vertex of `terrain` does not hold. */
function paintedMaterial(terrain: EditorTerrain, rules: GroundRules, cell: number): string {
  const held = terrain.names.materials[terrain.lanes.materials[cell] ?? 0];
  const material = rules.materials.find(({ tool, name }) => tool === 'ground' && name !== held);
  if (material === undefined) throw new Error('journey: the content has no ground a brush paints');
  return material.name;
}

/** A node near the place {@link TREE_AT} where `kind` stands, searched ring by ring; null for none. */
function treeNode(terrain: EditorTerrain, rules: GroundRules, kind: LandscapeKind) {
  const nodes = { width: terrain.width * HALF_CELLS_PER_CELL, height: terrain.height * HALF_CELLS_PER_CELL };
  const from = { hx: Math.floor(nodes.width * TREE_AT), hy: Math.floor(nodes.height * TREE_AT) };
  for (let ring = 0; ring <= TREE_SEARCH_NODES; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const place = { hx: from.hx + dx, hy: from.hy + dy, level: kind.highest, owner: null };
        if (landscapeRefusal(terrain, rules.grounds, kind, place) === null) return place;
      }
    }
  }
  return null;
}

/** The first node holding a landscape object outside `boxes`; null for a map with none. */
function objectNode(terrain: EditorTerrain, boxes: readonly NodeBox[]): number | null {
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const { objectType } = terrain.lanes;
  for (let node = 0; node < objectType.length; node++) {
    if (objectType[node] === NO_OBJECT) continue;
    if (!boxes.some((box) => inBox(box, node % width, Math.floor(node / width)))) return node;
  }
  return null;
}

const inBox = (box: NodeBox, hx: number, hy: number): boolean =>
  hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy;

/** Ground that takes every unit on every node of the map: the journey moves a start by a few cells, and
 *  where the game's placement takes it is the Players stage's own tests' to prove. */
function openGround(width: number, height: number): StartGround {
  const yes = () => true;
  return {
    width,
    height,
    footprint: () => null,
    keeps: yes,
    walls: yes,
    stands: yes,
    walks: yes,
    water: () => false,
    plants: yes,
  };
}

/**
 * The journey's edits on `model`, each one step as the stage that makes it records it: on the main map
 * a ground, a height and a tint stamp at its middle, a tree placed and an object taken off, the first
 * start moved, the first rule renamed and the first text record written; on the first sub-map a ground
 * stamp. An edit the map holds nothing for, such as a rule on a map without rules, is left out.
 */
export function makeJourneyEdits(
  model: MapModel,
  { rules, kinds, isHeadquarters }: JourneyContent,
): JourneyEdits {
  const history = createHistory();
  const { terrain } = model.main;
  const middle = middleOf(terrain);
  const cell = middle.row * terrain.width + middle.column;
  const material = paintedMaterial(terrain, rules, cell);
  const height = terrain.lanes.elevation[cell] ?? 0;
  const tint = TINT_COLOURS.find((colour) => colour !== terrain.lanes.tints[cell]) ?? TINT_COLOURS[0];
  const stampBox = boxRound(middle.column, middle.row, STAMP_BOX_CELLS);
  stampMiddle(model, history, null, rules, { kind: 'ground', material });
  stampMiddle(model, history, null, rules, RAISE);
  stampMiddle(model, history, null, rules, { kind: 'tint', colour: tint, landOnly: false });
  const boxes: NodeBox[] = [stampBox];

  const tree = [...kinds.values()].find((kind) => kind.grows && kind.ground.land);
  const at = tree === undefined ? null : treeNode(terrain, rules, tree);
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  let placed: number | null = null;
  if (tree !== undefined && at !== null) {
    placeLandscapeObject(model, history, null, rules.grounds, tree, at, { name: STEP, stage: 'objects' });
    placed = at.hy * nodeWidth + at.hx;
    boxes.push({ minHx: at.hx, maxHx: at.hx, minHy: at.hy, maxHy: at.hy });
  }
  const removed = objectNode(terrain, boxes);
  if (removed !== null) {
    eraseObjects(
      model,
      history,
      null,
      { nodes: new Set([removed]), shoals: new Set(), units: new Set() },
      { name: STEP, stage: 'objects' },
    );
    const hx = removed % nodeWidth;
    const hy = Math.floor(removed / nodeWidth);
    boxes.push({ minHx: hx, maxHx: hx, minHy: hy, maxHy: hy });
  }

  const moved = new Set<string>();
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const script = model.main.script;
  const seat = script.seats.find(
    (entry) => startOf(script, entry.seat, isHeadquarters, nodeWidth, nodeHeight) !== null,
  )?.seat;
  const start = seat === undefined ? null : startOf(script, seat, isHeadquarters, nodeWidth, nodeHeight);
  if (seat !== undefined && start !== null) {
    const anchor = { hx: start.headquarters.hx + START_SHIFT.hx, hy: start.headquarters.hy + START_SHIFT.hy };
    const change = moveStart(script, seat, anchor, openGround(nodeWidth, nodeHeight), isHeadquarters);
    if (change !== null && 'script' in change) {
      commitPlayersEdit(model, history, startEdit(STEP, script, change.script));
      for (const unit of change.placed) moved.add(unit.id);
    }
  }

  const rule = model.main.script.folders.flatMap((folder) => folder.rules)[0];
  if (rule !== undefined) {
    commitScriptEdit(
      model,
      history,
      setRule(model.main.script, rule.id, { setting: 'label', value: JOURNEY_LABEL }),
    );
  }
  const entry = mapTexts(model)
    .entries()
    .find(({ place }) => place.kind === 'record' && place.subMap === null);
  if (entry !== undefined)
    commitTextEdit(model, history, setText(model, entry, model.meta.language, JOURNEY_TEXT));

  const terrainBoxes = new Map<SubMapId | null, readonly NodeBox[]>([[null, boxes]]);
  const [first] = model.meta.subMaps;
  let subStamp: JourneyEdits['subStamp'] = null;
  if (first !== undefined) {
    const sub = scopeOf(model, first.id).terrain;
    const subMiddle = middleOf(sub);
    const subCell = subMiddle.row * sub.width + subMiddle.column;
    const subMaterial = paintedMaterial(sub, rules, subCell);
    stampMiddle(model, history, first.id, rules, { kind: 'ground', material: subMaterial });
    terrainBoxes.set(first.id, [boxRound(subMiddle.column, subMiddle.row, STAMP_BOX_CELLS)]);
    subStamp = { subMap: first.id, cell: subCell, material: subMaterial };
  }
  return {
    terrain: terrainBoxes,
    stamp: { cell, material, height, tint },
    subStamp,
    placed,
    removed,
    moved,
    rule: rule?.id ?? null,
    text: entry?.place.kind === 'record' ? entry.place.text : null,
  };
}

/** Each place two JSON values differ in, as a dotted path; a key one lacks is a place too. */
function jsonDifferences(before: unknown, after: unknown, path: string, out: string[]): void {
  if (Object.is(before, after)) return;
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null;
  if (!isObject(before) || !isObject(after) || Array.isArray(before) !== Array.isArray(after)) {
    out.push(path);
    return;
  }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]))
    jsonDifferences(before[key], after[key], path === '' ? key : `${path}.${key}`, out);
}

/** Each lane entry two terrains of one size differ in, as `lane@hx,hy` of its node, the vertex node of
 *  a cell lane's cell; and each dictionary name the second dropped or holds in another place. */
function terrainDifferences(before: EditorTerrain, after: EditorTerrain): string[] {
  if (before.width !== after.width || before.height !== after.height) return ['terrain size'];
  const out: string[] = [];
  for (const [dictionary, names] of Object.entries(before.names) as [
    keyof EditorTerrain['names'],
    string[],
  ][])
    if (names.some((name, at) => after.names[dictionary][at] !== name)) out.push(`names.${dictionary}`);
  if (JSON.stringify(before.fish) !== JSON.stringify(after.fish)) out.push('fish');
  const cells = before.width * before.height;
  const nodeWidth = before.width * HALF_CELLS_PER_CELL;
  for (const [lane, values] of Object.entries(before.lanes) as [
    keyof EditorTerrain['lanes'],
    ArrayLike<number>,
  ][]) {
    const now = after.lanes[lane];
    for (let at = 0; at < values.length; at++) {
      if (values[at] === now[at]) continue;
      if (values.length === cells) {
        const row = Math.floor(at / before.width);
        out.push(
          `${lane}@${(at % before.width) * HALF_CELLS_PER_CELL + (row & 1)},${row * HALF_CELLS_PER_CELL}`,
        );
      } else out.push(`${lane}@${at % nodeWidth},${Math.floor(at / nodeWidth)}`);
    }
  }
  return out;
}

const LANE_NODE = /^(\w+)@(\d+),(\d+)$/;

/**
 * What the documents `after` read back differ in from `before`, the unedited copy read back, beyond
 * the journey's `edits`: every lane outside the edits' boxes, any other part of a document, and any
 * edit the documents read back do not hold. Empty when the journey survived the save.
 */
export function journeyDifferences(before: MapDocuments, after: MapDocuments, edits: JourneyEdits): string[] {
  const unexpected: string[] = [];
  const scopes: [SubMapId | null, MapDocuments['main'], MapDocuments['main'] | undefined][] = [
    [null, before.main, after.main],
    ...[...before.subMaps].map(
      ([id, scope]): [SubMapId | null, MapDocuments['main'], MapDocuments['main'] | undefined] => [
        id,
        scope,
        after.subMaps.get(id),
      ],
    ),
  ];
  for (const [subMap, was, now] of scopes) {
    const where = subMap ?? 'main';
    if (now === undefined) {
      unexpected.push(`${where}: gone`);
      continue;
    }
    const boxes = edits.terrain.get(subMap) ?? [];
    for (const difference of terrainDifferences(editorTerrainOf(was.terrain), editorTerrainOf(now.terrain))) {
      const node = LANE_NODE.exec(difference);
      const inside = node !== null && boxes.some((box) => inBox(box, Number(node[2]), Number(node[3])));
      if (!inside) unexpected.push(`${where}.terrain: ${difference}`);
    }
    for (const kind of ['script', 'texts', 'briefing'] as const) {
      const differences: string[] = [];
      jsonDifferences(was[kind], now[kind], '', differences);
      for (const path of differences) {
        if (subMap === null && !expectedPath(kind, path, was, edits))
          unexpected.push(`${where}.${kind}: ${path}`);
        if (subMap !== null) unexpected.push(`${where}.${kind}: ${path}`);
      }
    }
  }
  const meta: string[] = [];
  jsonDifferences(before.meta, after.meta, '', meta);
  // A save over the stored map counts one revision more.
  const counted = after.meta.identity.revision === before.meta.identity.revision + 1;
  unexpected.push(
    ...meta.filter((path) => !(counted && path === 'identity.revision')).map((path) => `meta: ${path}`),
  );
  unexpected.push(...missingEdits(before, after, edits));
  return unexpected;
}

/** Whether `path` of document `kind` of the main map is a place the journey's edits write. */
function expectedPath(
  kind: 'script' | 'texts' | 'briefing',
  path: string,
  before: MapDocuments['main'],
  edits: JourneyEdits,
): boolean {
  const parts = path.split('.');
  if (kind === 'texts') return edits.text !== null && path.startsWith(`texts.${edits.text}.`);
  if (kind !== 'script') return false;
  if (parts[0] === 'units' && (parts[2] === 'hx' || parts[2] === 'hy')) {
    const unit = before.script.units[Number(parts[1])];
    return unit !== undefined && edits.moved.has(unit.id);
  }
  if (parts[0] === 'folders' && parts[2] === 'rules' && parts[4] === 'label') {
    const rule = before.script.folders[Number(parts[1])]?.rules[Number(parts[3])];
    return rule !== undefined && rule.id === edits.rule;
  }
  return false;
}

/** Whether the cell `cell` of `terrain` holds the material `material`. */
const holdsMaterial = (terrain: EditorTerrain, cell: number, material: string): boolean =>
  terrain.names.materials[terrain.lanes.materials[cell] ?? 0] === material;

/** The edits `after` does not hold: the stamps' values at their cells, the tree, the object taken off,
 *  the moved start, the rule's name and the text. */
function missingEdits(mapBefore: MapDocuments, mapAfter: MapDocuments, edits: JourneyEdits): string[] {
  const missing: string[] = [];
  const before = mapBefore.main;
  const after = mapAfter.main;
  const terrain = editorTerrainOf(after.terrain);
  const { cell, material, height, tint } = edits.stamp;
  if (!holdsMaterial(terrain, cell, material)) missing.push('the painted ground');
  const sub = edits.subStamp === null ? undefined : mapAfter.subMaps.get(edits.subStamp.subMap);
  if (
    edits.subStamp !== null &&
    (sub === undefined ||
      !holdsMaterial(editorTerrainOf(sub.terrain), edits.subStamp.cell, edits.subStamp.material))
  )
    missing.push(`the painted ground of ${edits.subStamp.subMap}`);
  if ((terrain.lanes.elevation[cell] ?? 0) <= height && height < RAISED_CAP)
    missing.push('the raised height');
  if (terrain.lanes.tints[cell] !== tint) missing.push('the tint');
  if (edits.placed !== null && terrain.lanes.objectType[edits.placed] === NO_OBJECT) missing.push('the tree');
  if (edits.removed !== null && terrain.lanes.objectType[edits.removed] !== NO_OBJECT)
    missing.push('the object taken off');
  const moved = after.script.units.filter(
    (unit, at) =>
      edits.moved.has(unit.id) &&
      (unit.hx !== before.script.units[at]?.hx || unit.hy !== before.script.units[at]?.hy),
  );
  if (moved.length !== edits.moved.size) missing.push('the moved start');
  const rule = after.script.folders.flatMap((folder) => folder.rules).find(({ id }) => id === edits.rule);
  if (edits.rule !== null && rule?.label !== JOURNEY_LABEL) missing.push("the rule's name");
  if (edits.text !== null && !Object.values(after.texts.texts[edits.text] ?? {}).includes(JOURNEY_TEXT))
    missing.push('the text');
  return missing;
}

/** What the game builds a map's world from. */
export interface PlayedContent {
  readonly ir: ContentIr;
  readonly content: ContentSet;
}

/** The world the game builds from a map's terrain and lowered script, seen by an observer with seed 1. */
export function journeyWorld(
  terrain: DecodedTerrain,
  lowered: LoweredScript,
  { ir, content }: PlayedContent,
): Simulation {
  return buildMapWorldFromInputs({
    map: lowerMapTerrain(terrain, ir),
    ir,
    script: lowered.script,
    entities: lowered.entities,
    content,
    session: mapSession(
      new URLSearchParams({ player: 'observer', seed: '1' }),
      mapLobbySlots(lowered.script),
    ),
    missions: true,
    save: null,
  }).sim;
}

/** The world the game builds from the main map `model` holds, its documents lowered as they stand. */
export function modelWorld(model: MapModel, played: PlayedContent): Simulation {
  const { terrain, script, texts } = model.main;
  const lowered = lowerMapScript(script, played.ir, { texts, meta: model.meta, mainScript: null });
  return journeyWorld(decodedTerrainOf(terrain), lowered, played);
}

/** What tells two built worlds apart: the state hash, which leaves out the ground and the rules, the
 *  fingerprint of the map the world stands on, and a digest of the missions it runs. */
export function worldFacts(sim: Simulation): { state: string; map: string | null; missions: string } {
  const missions = JSON.stringify(sim.missions?.missions ?? []);
  return {
    state: sim.hashState(),
    map: sim.mapFingerprint ?? null,
    missions: createHash('sha256').update(missions).digest('hex'),
  };
}
