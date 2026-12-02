import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  beginBrushStroke,
  beginRoadStroke,
  type brushFootprint,
  type GroundRules,
  groundFits,
  type RoadStroke,
  roadFootprint,
} from '@open-northland/editor/terrain';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { nodeBounds, type Tile } from '../../../../view/picking.js';
import { createBrushInput, type OpenStroke, type StrokeButton } from '../../brush/brush-input.js';
import { nodesAlong, stampSpacing, stampsAlong, type Vertex } from '../../brush/path.js';
import type { FixTool } from './fix-tool.js';
import { brushToolOf, roadModeOf, strokeName, type TerrainOptions } from './options.js';
import { type RoadBlocker, roadBlockersText } from './road-blockers.js';
import type { TerrainMap } from './stage.js';
import { ADDING_TOOLS, type BrushToolId, isBrushTool, STAMP_REPEAT_MS } from './tools.js';

export interface StrokesDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly rules: GroundRules;
  readonly map: Pick<TerrainMap, 'canvas' | 'nodeAt' | 'cellAt' | 'spaceGrabs' | 'armed' | 'roadBlocker'>;
  /** The options as they stand. */
  readonly options: () => TerrainOptions;
  /** The stamps of the brush the options hold. */
  readonly footprint: () => ReturnType<typeof brushFootprint>;
  /** „Popraw pole”, whose cell a press chooses. */
  readonly fix: Pick<FixTool, 'choice' | 'choose' | 'back'>;
  /** Whether the stage is open. */
  readonly open: () => boolean;
  /** Whether a popover or a dialog holds the keys. */
  readonly busy: () => boolean;
  /** The vertex a node of the map stands nearest. */
  readonly vertexOf: (node: Tile) => Vertex;
  /** Alt + click on a vertex, or on the node of „Droga”, or the cell of „Popraw pole”. */
  readonly pick: (at: Vertex) => void;
  readonly say: (text: string) => void;
  readonly quiet: () => void;
  /** A stroke of `tool` begins to paint: what it paints joins „Ostatnie”. */
  readonly began: (tool: BrushToolId) => void;
  /** A stroke ended or was taken back: the panel follows. */
  readonly ended: () => void;
}

/** The brush of the Terrain stage on the map: what a press of each tool paints, and what its end says. */
export interface Strokes {
  /** Whether a stroke is held, which keeps the tool and the brush it began with. */
  stroking(): boolean;
  /** Ends a stroke the pointer still holds, as leaving the stage does. */
  end(): void;
  dispose(): void;
}

export function createStrokes(deps: StrokesDeps): Strokes {
  const { model, scope, history, rules, map } = deps;
  const words = deps.words.terrain;
  const { terrain } = scope;
  let stroking = false;
  /** Whether the stroke in progress changed a tint. */
  let tintedSome = false;
  const stopListening = model.listen((change) => {
    if (change.subMap !== scope.subMap) return;
    if (change.kind === 'cells' && change.lane === 'tints') tintedSome = true;
  });
  /** The noise strokes begun, which seeds each its own patterns. */
  let noiseStrokes = 0;
  /** The road stroke in progress, whose skipped water nodes its end tells of. */
  let road: RoadStroke | null = null;
  const beginStroke = (button: StrokeButton): OpenStroke | null => {
    deps.quiet();
    tintedSome = false;
    const options = deps.options();
    const { tool } = options;
    // „Popraw pole” chooses the cell under the pointer, the last one a drag reaches.
    if (tool === 'fix') {
      const before = deps.fix.choice;
      return {
        stroke: { end: () => {}, cancel: () => deps.fix.back(before) },
        stamp: (at) => deps.fix.choose(at),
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
      deps.say(words.region.refusals.names);
      return null;
    }
    deps.began(tool);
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
    const stamps = deps.footprint();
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
    if (parts.length > 0) deps.say(joinSentences(deps.words.shell, parts));
  };

  const input = createBrushInput({
    canvas: map.canvas,
    // „Droga” stamps on the nodes of the lattice, „Popraw pole” on the cell under the pointer, every
    // other brush on the vertices of the cells.
    vertexAt(clientX, clientY) {
      const { tool } = deps.options();
      if (tool === 'fix') return map.cellAt(clientX, clientY);
      const node = map.nodeAt(clientX, clientY);
      if (node === null) return null;
      return tool === 'road' ? { column: node.col, row: node.row } : deps.vertexOf(node);
    },
    spaceGrabs: () => map.spaceGrabs(),
    // The right button paints the opposite of „Wysokość” and „Droga”; the other tools have none.
    paints: (button) => {
      const { tool } = deps.options();
      return (
        deps.open() &&
        tool !== 'pointer' &&
        tool !== 'weather' &&
        tool !== 'select' &&
        (button === 'main' || tool === 'height' || tool === 'road') &&
        !map.armed() &&
        !deps.busy()
      );
    },
    pick: deps.pick,
    begin: beginStroke,
    stroking(state) {
      stroking = state === 'began';
      if (stroking) return;
      const ended = road;
      road = null;
      const options = deps.options();
      if (state === 'cancelled' && options.tool !== 'fix') deps.say(words.strokeCancelled);
      else if (ended !== null) sayRoadLeft(ended);
      else if (options.tool === 'tint' && options.landOnly && !tintedSome) deps.say(words.tint.nothingTinted);
      deps.ended();
    },
  });
  return {
    stroking: () => stroking,
    end: () => input.end(),
    dispose() {
      input.dispose();
      stopListening();
    },
  };
}
