import type { MapNode } from '@open-northland/data';
import type { UnitId } from '@open-northland/map-format';
import type { ElevationField } from '@open-northland/render';
import type { Tile } from '@open-northland/world-view/picking';
import type { OutlineShape } from '../../brush/outline.js';
import type { NodeRange } from '../../layers/range.js';
import type { MapPick } from '../../shell/map/armed.js';
import type { ShowPlace } from '../../shell/map/show-on-map.js';
import type { ToolMouse } from '../../shell/status/mouse-line.js';
import type { StartWorld } from '../../units/start-ground.js';
import type { HexNames } from '../../view/hex-names.js';
import type { UnitKind } from '../../view/pointer.js';
import type { SignpostAids } from '../../view/signposts.js';
import type { UnitPreview } from '../../view/unit-preview.js';
import type { GhostView } from './ghost.js';
import type { ObjectMarks } from './marks.js';

/** A point in world px, before the camera. */
export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

/** The map as the Obiekty stage's tools use it. */
export interface ObjectsMap {
  /** Arm the map for `pick`, ending any pick armed before. */
  arm(pick: MapPick): void;
  /** End the armed pick without calling it cancelled. */
  release(): void;
  readonly canvas: HTMLCanvasElement;
  /** The node under a client point of the map, or null off the map or over the interface. */
  nodeAt(clientX: number, clientY: number): Tile | null;
  /** The world point under a client point, past the map's edge and over the interface too. */
  worldAt(clientX: number, clientY: number): WorldPoint;
  /** The ground's lift, which raises a node and what stands on it up the screen. */
  readonly lift: Pick<ElevationField, 'maxLift' | 'liftAtNode'>;
  /** What the tool does with the mouse and the keys now, or null once it is put down. */
  setMouse(mouse: ToolMouse | null): void;
  /** The tool armed by its name, which the status bar shows with the way back to the pointer; null for
   *  the pointer. */
  tool(name: string | null): void;
  /** Bring the nodes of `box` into view when none of them shows. */
  reveal(box: NodeRange): void;
  /** The nodes the view shows now; null for none. */
  shownNodes(): NodeRange | null;
  /** Show the ghost, or hide it with null. */
  ghost(view: GhostView | null): void;
  /** What a held signpost shows, as the game shows a player placing one. */
  readonly signposts: Pick<SignpostAids, 'hold' | 'listen'>;
  /** The name of the building whose walls stand on node `(hx, hy)` in the world the view shows, null
   *  for none: the game clears the landscape objects there when it places the building. */
  buildingAt(hx: number, hy: number): string | null;
  /** The building whose walls stand on a node, by an index into the node lanes, in the world the view
   *  shows; null for none. */
  buildingOn(node: number): UnitId | null;
  /** The node of the landscape object drawn front-most under a client point; null for none. */
  objectAt(clientX: number, clientY: number): Tile | null;
  /** The unit of the documents whose building, settler, vehicle or signpost a click on a client point
   *  takes in the world the view shows, of the drawn kind `only` where given; null for none. */
  unitAt(clientX: number, clientY: number, only?: UnitKind): UnitId | null;
  /** The unit of the documents entity `id` of the world the view shows stands as; null for an entity no
   *  unit places, as a resource. */
  unitOfEntity(id: number): UnitId | null;
  /** Whether a settler can walk node `(hx, hy)` in the world the view shows. */
  walkable(hx: number, hy: number): boolean;
  /** Whether a held Space gives the left button to grabbing the map. */
  spaceGrabs(): boolean;
  /** Whether the map waits for a pick, which takes the left button. */
  armed(): boolean;
  /** Outline `shape` round node `at`, red where the brush would place nothing; null shows no outline. */
  outline(at: MapNode | null, shape: OutlineShape, refused?: boolean): void;
  /** What the tools mark over the map. */
  readonly marks: Pick<
    ObjectMarks,
    'erasing' | 'found' | 'selected' | 'rectangle' | 'shoals' | 'sowing' | 'sown' | 'links'
  >;
  /** Centre the view on node `(hx, hy)`. */
  centreOn(hx: number, hy: number): void;
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  readonly showPlace: ShowPlace;
  /** The interface scale of the editor's plane, which a dialog takes. */
  scale(): number;
  /** An owner's colour on the map. */
  ownerColour(player: number): number;
  /** The units the map shows before the world the view draws has them: the building a click would
   *  place, and the units an edit just put on a node. */
  readonly units: Pick<UnitPreview, 'hover' | 'hold'>;
  /** The editor world the view shows now, and what names its things. */
  world(): StartWorld & { readonly hexNames: HexNames };
  /** Load the art of the people of tribe type `tribe`, so a unit of it placed later shows at once. */
  prepareTribe(tribe: number): void;
}
