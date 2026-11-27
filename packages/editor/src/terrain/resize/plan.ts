import type { MetaDocument, ScriptDocument, SubMapId } from '@open-northland/data/map-format';
import { type Change, commitDocumentEdit, type History } from '../../history/index.js';
import {
  type CatalogueText,
  type EditorTerrain,
  type EditStep,
  type MapContent,
  type MapModel,
  movedTerrain,
  nodeShift,
  type ResizeFrame,
  type ResizeRequest,
  resizeFrame,
  scopeOf,
  type TerrainLosses,
  terrainLosses,
} from '../../model/index.js';
import type { GroundRules } from '../ground-rules.js';
import { movedMarks, movedScript, type ScriptLosses } from './documents.js';
import { settleResizedGround } from './ground.js';

/** Everything a resize cuts off, which the author is told before. */
export interface ResizeLosses extends TerrainLosses, ScriptLosses {
  /** Warnings marked „Tak ma być” on cells cut off. */
  readonly marks: number;
}

/** What a resize would do, as the author sees it before: where it puts the map, what it cuts off, and
 *  the rule lines kept as written that it leaves as they are, numbers and all, where the map's corner
 *  moves (zero where it stays). */
export interface ResizePreview {
  readonly frame: ResizeFrame;
  readonly lost: ResizeLosses;
  readonly rawLines: number;
}

/** A resize of the main map or a sub-map, made from the documents in place and put in place by
 *  {@link commitResize} as one undo step. */
export interface MapResize extends ResizePreview {
  readonly subMap: SubMapId | null;
  /** The documents it was made from, which must stand in place when it is committed. */
  readonly base: {
    readonly terrain: EditorTerrain;
    readonly script: ScriptDocument;
    readonly meta: MetaDocument;
  };
  readonly terrain: EditorTerrain;
  readonly script: ScriptDocument;
  readonly meta: MetaDocument;
}

/** The parts of the model a resize's documents touch. */
const RESIZE_PARTS = ['units', 'rules', 'terrain'] as const;

/** The undo step of a resize to `frame`. */
function resizeStep(frame: ResizeFrame): CatalogueText {
  return { key: 'terrain.steps.resize', params: { width: frame.width, height: frame.height } };
}

/** The documents of the scope `subMap` of `map` in `frame`, and the preview of the resize. */
function resizedDocuments(map: MapContent, subMap: SubMapId | null, request: ResizeRequest) {
  const { terrain, script } = scopeOf(map, subMap);
  const frame = resizeFrame(terrain, request);
  const documents = movedScript(script, terrain, frame, nodeShift(frame));
  const marks = movedMarks(map.meta, subMap, terrain, frame);
  const corner = frame.west !== 0 || frame.north !== 0;
  const preview: ResizePreview = {
    frame,
    lost: { ...terrainLosses(terrain, frame), ...documents.lost, marks: marks.removed },
    rawLines: corner ? rawLinesOf(script) : 0,
  };
  return { preview, script: documents.script, meta: marks.meta };
}

/**
 * What the resize `request` of the scope `subMap` of `map` would do, its new lanes left unmade: a pass
 * over the cells and nodes it cuts off and over the script. Throws a RangeError for a size
 * `sideRefusal` refuses.
 */
export function previewResize(
  map: MapContent,
  subMap: SubMapId | null,
  request: ResizeRequest,
): ResizePreview {
  return resizedDocuments(map, subMap, request).preview;
}

/**
 * The resize `request` of the scope `subMap` of `map`, its other scopes left as they are: the terrain
 * in its new frame (`movedTerrain`), the script with everything on the map at its moved node and what
 * the frame cuts off taken out (`movedScript`), the marks on its cells moved, and what goes. Throws a
 * RangeError for a size `sideRefusal` refuses.
 */
export function planResize(map: MapContent, subMap: SubMapId | null, request: ResizeRequest): MapResize {
  const { terrain, script } = scopeOf(map, subMap);
  const resized = resizedDocuments(map, subMap, request);
  return {
    ...resized.preview,
    subMap,
    base: { terrain, script, meta: map.meta },
    terrain: movedTerrain(terrain, resized.preview.frame),
    script: resized.script,
    meta: resized.meta,
  };
}

/** Whether `lost` holds anything at all: a resize that cuts nothing off is no loss to confirm. */
export function losesAnything(lost: ResizeLosses): boolean {
  return (
    lost.objects.size > 0 ||
    lost.shoals > 0 ||
    lost.roads > 0 ||
    lost.tinted > 0 ||
    lost.handFixed > 0 ||
    lost.units.length > 0 ||
    lost.places.length > 0 ||
    lost.weather.clipped > 0 ||
    lost.weather.removed > 0 ||
    lost.siege !== null ||
    lost.heroes !== null ||
    lost.startPositions > 0 ||
    lost.marks > 0
  );
}

/** The rule lines of `script` kept as written. */
function rawLinesOf(script: ScriptDocument): number {
  let count = 0;
  for (const folder of script.folders) {
    for (const rule of folder.rules) {
      for (const line of [...rule.conditions, ...rule.actions]) if (line.op === 'raw') count++;
    }
  }
  return count;
}

/**
 * Puts `resize` in place as one undo step of the Terrain stage: the terrain in its new frame, its ground
 * brought up to `rules` along the sides that moved (`settleResizedGround`), then the script and the meta
 * document. An undo puts back the very terrain the resize replaced. Refuses a resize made from other
 * documents than those in place before it changes anything; the terrain it holds goes to the model, so
 * a resize is put in place once.
 */
export function commitResize(model: MapModel, history: History, rules: GroundRules, resize: MapResize): void {
  const { subMap, base } = resize;
  const scope = scopeOf(model, subMap);
  if (scope.terrain !== base.terrain || scope.script !== base.script || model.meta !== base.meta)
    throw new Error('resize: made from other documents than those in place');
  const step = resizeStep(resize.frame);
  const named: EditStep = { name: step, stage: 'terrain' };
  history.begin(step);
  try {
    const moved = { columns: resize.frame.west, rows: resize.frame.north };
    const replaced = model.replaceTerrain(subMap, resize.terrain, named, moved);
    let settled: Change | null;
    try {
      settled = settledGround(model, subMap, resize, rules, named);
    } catch (error) {
      // A resize goes in whole or not at all.
      replaced.revert();
      throw error;
    }
    history.record(replaced);
    if (settled !== null) history.record(settled);
    commitDocumentEdit(model, history, {
      stage: 'terrain',
      subMap,
      step,
      swaps: [
        { document: 'script', subMap, base: base.script, next: resize.script, parts: RESIZE_PARTS },
        { document: 'meta', base: base.meta, next: resize.meta, parts: RESIZE_PARTS },
      ],
    });
  } finally {
    history.end();
  }
}

/** The ground of the terrain `resize` put in place brought up to `rules`, as a change in effect, or
 *  null when the rules left it as it was; a write that throws is taken back before the error goes on. */
function settledGround(
  model: MapModel,
  subMap: SubMapId | null,
  resize: MapResize,
  rules: GroundRules,
  named: EditStep,
): Change | null {
  const edit = model.editTerrain(subMap);
  try {
    settleResizedGround(resize.base.terrain, scopeOf(model, subMap).terrain, resize.frame, edit, rules);
  } catch (error) {
    edit.finish(named)?.revert();
    throw error;
  }
  return edit.finish(named);
}
