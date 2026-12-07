import type { SubMapId } from '@open-northland/data';
import type { BriefingDocument, ScriptDocument } from '@open-northland/map-format';
import { type Change, commitDocumentEdit, type History } from '../../history/index.js';
import { growsPastCap, mapBytes, scopeBytes } from '../../io/index.js';
import {
  type CatalogueText,
  decodedTerrainOf,
  type EditorDocument,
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
import { movedBriefing } from './briefing.js';
import { movedMarks, movedScript, type ScriptLosses } from './documents.js';
import { settleResizedGround } from './ground.js';

/** Everything a resize cuts off, which the author is told before. */
export interface ResizeLosses extends TerrainLosses, ScriptLosses {
  /** The briefing's views onto a node cut off: each goes, so its page no longer moves the view. */
  readonly views: number;
  /** The briefing's map views round a node cut off: each goes, so its page no longer shows that place. */
  readonly mapViews: number;
  /** Warnings marked „Tak ma być” on cells cut off. */
  readonly marks: number;
}

/** What stood off the old map already and moves on with the map: places and the briefing's views onto
 *  a node. */
export interface ResizeStrays {
  readonly places: number;
  readonly views: number;
  readonly mapViews: number;
}

/** What a resize would do, as the author sees it before: where it puts the map and what it cuts off. */
export interface ResizePreview {
  readonly frame: ResizeFrame;
  readonly lost: ResizeLosses;
  readonly strays: ResizeStrays;
}

/** A resize of the main map or a sub-map, made from the documents in place and put in place by
 *  {@link commitResize} as one undo step. */
interface MapResize extends ResizePreview {
  readonly subMap: SubMapId | null;
  /** The documents it was made from, which must stand in place when it is committed. */
  readonly base: {
    readonly terrain: EditorTerrain;
    readonly script: ScriptDocument;
    readonly briefing: BriefingDocument;
    readonly editor: EditorDocument;
  };
  readonly terrain: EditorTerrain;
  readonly script: ScriptDocument;
  readonly briefing: BriefingDocument;
  readonly editor: EditorDocument;
}

/** The parts of the model a resize's documents touch, and its briefing's. */
const RESIZE_PARTS = ['units', 'rules', 'terrain'] as const;
const BRIEFING_PARTS = ['texts'] as const;

/** The undo step of a resize to `frame`. */
function resizeStep(frame: ResizeFrame): CatalogueText {
  return { key: 'terrain.steps.resize', params: { width: frame.width, height: frame.height } };
}

/** The documents of the scope `subMap` of `map` in `frame`, and the preview of the resize. */
function resizedDocuments(map: MapContent, subMap: SubMapId | null, request: ResizeRequest) {
  const { terrain, script, briefing } = scopeOf(map, subMap);
  const frame = resizeFrame(terrain, request);
  const shift = nodeShift(frame);
  const documents = movedScript(script, terrain, frame, shift);
  const pages = movedBriefing(briefing, terrain, frame, shift);
  const marks = movedMarks(map.editor, subMap, terrain, frame);
  const preview: ResizePreview = {
    frame,
    lost: {
      ...terrainLosses(terrain, frame),
      ...documents.lost,
      views: pages.cut,
      mapViews: pages.cutMapViews,
      marks: marks.removed,
    },
    strays: { places: documents.strayPlaces, views: pages.strays, mapViews: pages.strayMapViews },
  };
  return { preview, script: documents.script, briefing: pages.briefing, editor: marks.editor };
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
 * the frame cuts off taken out (`movedScript`), the briefing's moves of the view and map
 * views onto a node moved (`movedBriefing`), the marks on its cells moved, and what goes. Throws a
 * RangeError for a size `sideRefusal` refuses.
 */
export function planResize(map: MapContent, subMap: SubMapId | null, request: ResizeRequest): MapResize {
  const { terrain, script, briefing } = scopeOf(map, subMap);
  const resized = resizedDocuments(map, subMap, request);
  return {
    ...resized.preview,
    subMap,
    base: { terrain, script, briefing, editor: map.editor },
    terrain: movedTerrain(terrain, resized.preview.frame),
    script: resized.script,
    briefing: resized.briefing,
    editor: resized.editor,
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
    lost.views > 0 ||
    lost.mapViews > 0 ||
    lost.marks > 0
  );
}

/** Why a resize was not put in place: the map's documents would grow past what the game loads
 *  (`growsPastCap`). */
export type ResizeRefusal = 'tooLarge';

/**
 * Puts `resize` in place as one undo step of the Terrain stage: the terrain in its new frame, its ground
 * brought up to `rules` along the sides that moved (`settleResizedGround`), then the script, the briefing and
 * the editor's document. An undo puts back the very terrain the resize replaced. Returns why a resize that
 * would take the map past the size the game loads, as measured before its ground is settled, changes
 * nothing; null once it is in place. Throws for a resize made from other documents than those in place
 * before it changes anything; the terrain it holds goes to the model, so a resize is put in place once.
 */
export function commitResize(
  model: MapModel,
  history: History,
  rules: GroundRules,
  resize: MapResize,
): ResizeRefusal | null {
  const { subMap, base } = resize;
  const scope = scopeOf(model, subMap);
  if (
    scope.terrain !== base.terrain ||
    scope.script !== base.script ||
    scope.briefing !== base.briefing ||
    model.editor !== base.editor
  )
    throw new Error('resize: made from other documents than those in place');
  const bytes = mapBytes(model);
  const resized = {
    terrain: decodedTerrainOf(resize.terrain),
    script: resize.script,
    texts: scope.texts,
    briefing: resize.briefing,
  };
  if (growsPastCap(bytes.total, bytes.total - bytes.scope(subMap) + scopeBytes(resized))) return 'tooLarge';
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
        { document: 'briefing', subMap, base: base.briefing, next: resize.briefing, parts: BRIEFING_PARTS },
        { document: 'editor', base: base.editor, next: resize.editor, parts: RESIZE_PARTS },
      ],
    });
  } finally {
    history.end();
  }
  return null;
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
