import {
  type Camera,
  type DrawItem,
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type WorldRenderer,
} from '@open-northland/render';
import { type CameraController, clientToScreen, screenScale } from '@open-northland/world-view/camera/index';
import {
  clientToTile,
  isHitTarget,
  nodeBounds,
  type Pickable,
  screenToWorld,
  type Tile,
  topTargetAt,
  worldToScreen,
  worldToTile,
} from '@open-northland/world-view/picking';
import type { Application } from 'pixi.js';
import { type CellGrid, cellUnder } from '../layers/cells.js';
import type { EditorShellDeps } from '../shell/index.js';
import type { CursorPosition } from '../shell/status/position.js';
import type { DrawnLandscape } from './landscape.js';

interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

export interface MapPointerDeps {
  readonly canvas: HTMLCanvasElement;
  readonly app: Application;
  readonly renderer: Pick<WorldRenderer, 'drawnItems' | 'entityBounds' | 'entityPixelHit'>;
  readonly camera: Pick<CameraController, 'camera'>;
  readonly elevation: ElevationField;
  /** The map's size in cells. */
  readonly mapSize: { readonly width: number; readonly height: number };
  readonly cells: CellGrid;
  readonly landscape: Pick<DrawnLandscape, 'objectAt'>;
  /** Whether the see-through view is on, whose houses a click goes through. */
  readonly seesThrough: () => boolean;
  /** Whether the interface over the map takes a client point. */
  readonly claims: (clientX: number, clientY: number) => boolean;
}

/** The pointer over the map: what lies under a client point, and the cursor's position as the pointer and
 *  the camera move. */
export interface MapPointer
  extends Pick<EditorShellDeps, 'nodeAt' | 'worldAt' | 'cellAt' | 'objectAt' | 'unitEntityAt'> {
  /** The cursor's position, and past the map's edge the node it would be on, once the pointer or the
   *  camera moved since the last read; undefined while neither did. */
  moved(): { readonly position: CursorPosition; readonly beyond: Tile | null } | undefined;
  /** The client point node `(hx, hy)` is drawn at, lifted by its ground. */
  clientAt(hx: number, hy: number): ClientPoint;
}

/** The kinds a click takes a unit of the documents as, in the order the game's click ranks them: a
 *  person or animal before a building, a vehicle and a signpost, whatever draws in front. */
const UNIT_RANK = ['settler', 'building', 'vehicle', 'signpost'] as const;
export type UnitKind = (typeof UNIT_RANK)[number];

/** The pick box of a drawn kind a person, animal, building, vehicle or signpost of the documents stands
 *  as; null for any other kind. */
function unitKindOf(kind: DrawItem['kind']): UnitKind | null {
  return UNIT_RANK.find((each) => each === kind) ?? null;
}

/** A building's or vehicle's box overhangs its picture, so it takes a click on a solid texel alone, as
 *  in the game; a person keeps its generous box. */
const usesPixels = (kind: UnitKind): boolean => kind === 'building' || kind === 'vehicle';

/** The target under world point `(wx, wy)` of the first kind of {@link UNIT_RANK} with one there, the
 *  front-most of that kind, or of kind `only` alone where given, as a pick of one kind reads only its
 *  own; null for none. A faded house gives way to what stands behind it, whatever its kind. */
export function rankedUnitAt(
  targets: readonly Pickable[],
  wx: number,
  wy: number,
  only?: UnitKind,
): Pickable | null {
  for (const kind of only === undefined ? UNIT_RANK : [only]) {
    const hit = topTargetAt(
      targets.filter((target) => target.kind === kind),
      wx,
      wy,
    );
    if (hit !== null) return hit.faded === true && only === undefined ? topTargetAt(targets, wx, wy) : hit;
  }
  return null;
}

export function watchMapPointer(deps: MapPointerDeps, signal: AbortSignal): MapPointer {
  const { canvas, app, renderer, camera, elevation, mapSize, cells, claims } = deps;
  // The pointer in client px, null once it left the window; a new object per move.
  let pointer: ClientPoint | null = null;
  window.addEventListener(
    'pointermove',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
    },
    { signal },
  );
  // A null `relatedTarget` is the pointer leaving the window.
  window.addEventListener(
    'pointerout',
    (event) => {
      if (event.relatedTarget === null) pointer = null;
    },
    { signal },
  );
  const mapView = () => ({
    canvas,
    resolution: app.renderer.resolution,
    camera: camera.camera(),
    elevation,
    mapSize,
  });
  const cursorPosition = (at: ClientPoint | null): CursorPosition => {
    if (at === null || claims(at.x, at.y)) return null;
    return clientToTile(mapView(), at.x, at.y) ?? 'offMap';
  };
  /** The world point under a client point. */
  const worldAt = (at: ClientPoint): { readonly x: number; readonly y: number } => {
    const view = mapView();
    const screen = clientToScreen(view.canvas, view.resolution, at.x, at.y);
    return screenToWorld(view.camera, screen.x, screen.y);
  };
  /** World px that `screenPx` px on the screen show at the camera's zoom. */
  const worldPx = (screenPx: number): number => screenPx / (camera.camera().scale ?? 1);
  /** The node a client point past the map's edge would be on. */
  const beyondAt = (at: ClientPoint): Tile => {
    const world = worldAt(at);
    return worldToTile(world.x, world.y, elevation);
  };
  // The position is read again only when the pointer or the camera moved.
  let readAt: ClientPoint | null | undefined;
  let readView: Camera | undefined;
  return {
    nodeAt(x, y) {
      const position = cursorPosition({ x, y });
      return position === null || position === 'offMap' ? null : position;
    },
    worldAt: (x, y) => worldAt({ x, y }),
    cellAt(x, y) {
      if (claims(x, y)) return null;
      const at = worldAt({ x, y });
      return cellUnder(at.x, at.y, cells, elevation.maxLift);
    },
    objectAt(x, y, leastPx = 0) {
      if (claims(x, y)) return null;
      const at = worldAt({ x, y });
      const node = deps.landscape.objectAt(at.x, at.y, elevation.maxLift, worldPx(leastPx));
      const nodeWidth = nodeBounds(mapSize).width;
      return node === null ? null : { col: node % nodeWidth, row: Math.floor(node / nodeWidth) };
    },
    unitEntityAt(x, y, leastPx = 0, only) {
      if (claims(x, y)) return null;
      const at = worldAt({ x, y });
      const least = worldPx(leastPx);
      const through = deps.seesThrough();
      // The frame's drawn items, which the view bounds, as the game's own click reads them.
      const targets = renderer.drawnItems().flatMap((item): Pickable[] => {
        const kind = unitKindOf(item.kind);
        const box = renderer.entityBounds(item.ref);
        const large =
          least === 0 || (box !== undefined && Math.max(box.maxX - box.minX, box.maxY - box.minY) >= least);
        if (kind === null || !isHitTarget(item) || !large) return [];
        const pixelHit = usesPixels(kind)
          ? (wx: number, wy: number) => renderer.entityPixelHit(item.ref, wx, wy)
          : undefined;
        const faded = through && kind === 'building';
        return [{ ref: item.ref, x: item.x, y: item.y, kind, box, pixelHit, faded }];
      });
      return rankedUnitAt(targets, at.x, at.y, only)?.ref ?? null;
    },
    clientAt(hx, hy) {
      const view = mapView();
      const screen = worldToScreen(
        view.camera,
        halfCellToScreenX(hx, hy),
        halfCellToScreenY(hy) - elevation.liftAtNode(hx, hy),
      );
      const { sx, sy, rect } = screenScale(canvas, view.resolution);
      return { x: rect.left + screen.x / sx, y: rect.top + screen.y / sy };
    },
    moved() {
      const view = camera.camera();
      if (pointer === readAt && view === readView) return undefined;
      readAt = pointer;
      readView = view;
      const position = cursorPosition(pointer);
      return { position, beyond: position === 'offMap' && pointer !== null ? beyondAt(pointer) : null };
    },
  };
}
