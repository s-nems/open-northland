import {
  type EntityBounds,
  type SelectionEllipse,
  type SelectionRingBody,
  selectionEllipseOf,
  type WorldRenderer,
} from '@open-northland/render';
import { nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import { placedPositionOf } from '@open-northland/world/game/snapshot/index';
import { unitKindOfEntity } from '../../view/world-units.js';

type UnitKind = NonNullable<ReturnType<typeof unitKindOfEntity>>;

/** The ring the game draws round each kind of unit, and which of two on one node a ring goes round:
 *  the lower the rank, the sooner. */
const BODY_OF: Readonly<Record<UnitKind, SelectionRingBody>> = {
  building: 'sprite',
  vehicle: 'sprite',
  person: 'settler',
  animal: 'creature',
  signpost: 'creature',
};
const RANK_OF: Readonly<Record<UnitKind, number>> = {
  building: 0,
  vehicle: 1,
  person: 2,
  animal: 3,
  signpost: 4,
};

/** A landscape object's ring is the ground ellipse the game fits to a building's picture, at least this
 *  many world px either way: an editor design value, about a small bush's half-width. */
const LANDSCAPE_LEAST_RX = 10;
/** A node with no picture to fit, as a shoal's: the half-cell diamond, in world px. */
export const NODE_RING = { cx: 0, cy: 0, rx: 17, ry: 9.5 } as const;

/** The unit entity on each node of a world, the front-most kind first, indexed once a world. */
const entitiesOnNodes = new WeakMap<WorldSnapshot, ReadonlyMap<number, { id: number; kind: UnitKind }>>();

export interface RingSizeDeps {
  readonly world: () => { readonly snapshot: WorldSnapshot };
  readonly renderer: Pick<WorldRenderer, 'entitySelectionEllipse'>;
  /** The world box of the landscape object drawn on a node; undefined for none. */
  readonly objectBounds: (node: number) => EntityBounds | undefined;
  readonly nodeWidth: () => number;
}

/** The ring round the thing on node `node`, whose feet stand at world x `feetX`. */
export type RingOf = (node: number, feetX: number) => SelectionEllipse;

/**
 * The ring round what stands on a node, in world px from its feet, as the game sizes a selected thing's:
 * a unit's by its kind (a building or vehicle fitted to its picture), a landscape object as wide as its
 * picture, else the node's diamond. Its cost is one pass over the world's entities a world built.
 */
export function createRingSizes(deps: RingSizeDeps): RingOf {
  const onNodes = (snapshot: WorldSnapshot): ReadonlyMap<number, { id: number; kind: UnitKind }> => {
    let index = entitiesOnNodes.get(snapshot);
    if (index !== undefined) return index;
    const width = deps.nodeWidth();
    const made = new Map<number, { id: number; kind: UnitKind }>();
    for (const entity of snapshot.entities) {
      const kind = unitKindOfEntity(entity);
      const position = kind === null ? undefined : placedPositionOf(entity);
      if (kind === null || position === undefined) continue;
      const at = nodeOfPosition(position.x, position.y);
      const node = at.hy * width + at.hx;
      const held = made.get(node);
      if (held === undefined || RANK_OF[kind] < RANK_OF[held.kind]) made.set(node, { id: entity.id, kind });
    }
    entitiesOnNodes.set(snapshot, made);
    index = made;
    return index;
  };
  return (node, feetX) => {
    const unit = onNodes(deps.world().snapshot).get(node);
    if (unit !== undefined) return deps.renderer.entitySelectionEllipse(unit.id, BODY_OF[unit.kind], feetX);
    const bounds = deps.objectBounds(node);
    return bounds === undefined ? NODE_RING : selectionEllipseOf('sprite', bounds, feetX, LANDSCAPE_LEAST_RX);
  };
}
