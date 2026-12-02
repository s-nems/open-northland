import type { Camera, DrawItem, ElevationField, WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { type CameraController, clientToScreen } from '../../../view/camera/index.js';
import {
  clientToTile,
  isHitTarget,
  nodeBounds,
  type Pickable,
  screenToWorld,
  type Tile,
  topTargetAt,
  worldToTile,
} from '../../../view/picking.js';
import { type CellGrid, cellUnder, type GridCell } from '../layers/cells.js';
import type { CursorPosition } from '../shell/position.js';
import type { DrawnLandscape } from './landscape.js';

interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

export interface MapPointerDeps {
  readonly canvas: HTMLCanvasElement;
  readonly app: Application;
  readonly renderer: Pick<WorldRenderer, 'drawnItems' | 'entityBounds'>;
  readonly camera: Pick<CameraController, 'camera'>;
  readonly elevation: ElevationField;
  /** The map's size in cells. */
  readonly mapSize: { readonly width: number; readonly height: number };
  readonly cells: CellGrid;
  readonly landscape: Pick<DrawnLandscape, 'objectAt'>;
  /** Whether the interface over the map takes a client point. */
  readonly claims: (clientX: number, clientY: number) => boolean;
}

/** The pointer over the map: what lies under a client point, and the cursor's position as the pointer and
 *  the camera move. */
export interface MapPointer {
  /** The node under a client point of the map, or null off the map or over the interface. */
  nodeAt(clientX: number, clientY: number): Tile | null;
  /** The world point under a client point, past the map's edge and over the interface too. */
  worldAt(clientX: number, clientY: number): { readonly x: number; readonly y: number };
  /** The cell whose ground is drawn under a client point, or null off the map or over the interface. */
  cellAt(clientX: number, clientY: number): GridCell | null;
  /** The node of the landscape object drawn front-most under a client point, of a picture `leastPx` px or
   *  more on the screen; null for none. */
  objectAt(clientX: number, clientY: number, leastPx?: number): Tile | null;
  /** The world entity of a building, settler, vehicle or signpost drawn front-most under a client point,
   *  `leastPx` px or more on the screen; null for none. */
  unitEntityAt(clientX: number, clientY: number, leastPx?: number): number | null;
  /** The cursor's position, and past the map's edge the node it would be on, once the pointer or the
   *  camera moved since the last read; undefined while neither did. */
  moved(): { readonly position: CursorPosition; readonly beyond: Tile | null } | undefined;
}

/** The pick box of a drawn kind a building, a person, a vehicle or a signpost of the documents stands
 *  as; null for any other kind. */
function unitKindOf(kind: DrawItem['kind']): 'building' | 'settler' | 'vehicle' | 'signpost' | null {
  return kind === 'building' || kind === 'settler' || kind === 'vehicle' || kind === 'signpost' ? kind : null;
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
    unitEntityAt(x, y, leastPx = 0) {
      if (claims(x, y)) return null;
      const at = worldAt({ x, y });
      const least = worldPx(leastPx);
      // The frame's drawn items, which the view bounds, as the game's own click reads them.
      const targets = renderer.drawnItems().flatMap((item): Pickable[] => {
        const kind = unitKindOf(item.kind);
        const box = renderer.entityBounds(item.ref);
        const large =
          least === 0 || (box !== undefined && Math.max(box.maxX - box.minX, box.maxY - box.minY) >= least);
        return kind === null || !isHitTarget(item) || !large
          ? []
          : [{ ref: item.ref, x: item.x, y: item.y, kind, box }];
      });
      return topTargetAt(targets, at.x, at.y)?.ref ?? null;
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
