import { entityById, type WorldSnapshot } from '@open-northland/sim';
import { Container, Graphics, type Mesh } from 'pixi.js';
import { classify, readPosition } from '../../data/scene/snapshot-readers/index.js';
import type { SelectionEllipse } from '../../data/sprites/atlas.js';
import type { ElevationField } from '../../data/terrain/index.js';
import { feetAnchor } from '../overlays/entity-anchor.js';
import { retireUndrawn } from '../overlays/retained-pool.js';
import type { DrawnGeometry } from '../sprite-pool/index.js';
import {
  mintRangeRing,
  RANGE_RING_KINDS,
  type RangeMetric,
  type RangeRing,
  type RangeRingKind,
} from './range-ring.js';
import { DEFAULT_SELECTION_STYLE, type SelectionStyle } from './style.js';
import { drawUnitSelectionRing, selectionEllipseOf } from './unit-ring.js';

/**
 * The selection layer - a feet-anchored ring under each selected entity, drawn in world space below the
 * sprite layer so it reads as a marker on the ground. Selection is a client-side view concern, not sim
 * state: the app owns the selected-id set and this layer only projects it, resolving each id through
 * `entityById` so cost follows the selection rather than the map.
 */

/** Neutral selection colour for unowned objects and the white-ring option. */
const RING_COLOR = 0xf2e8c9;

const NO_IDS: ReadonlySet<number> = new Set();
const NO_RANGES: readonly RangeRing[] = [];

export interface SelectionFrame {
  readonly snapshot: WorldSnapshot;
  /** Logical screen pixels per world pixel; absent means the unscaled test/shot view. */
  readonly zoom?: number;
  readonly selectionStyle?: SelectionStyle | undefined;
  /** Authored ground markers and drawn bounds, anchored with the displayed sprites. */
  readonly drawn?: DrawnGeometry;
  /** The terrain height field - lifts a ring onto sloped ground. Absent → no lift (flat). */
  readonly elevation?: ElevationField;
}

export class SelectionLayer {
  readonly container = new Container();
  /** One persistent ring per selected entity id. */
  private readonly rings = new Map<number, Graphics>();
  private readonly focusRings = new Map<number, Graphics>();
  private readonly seenFocus = new Set<number>();
  /** Per kind, one persistent range circle per centre entity id, kept with the radius it was authored at
   *  so a re-sized range redraws rather than keeping a stale circle. */
  private readonly rangeRings: Readonly<
    Record<RangeRingKind, Map<number, { g: Mesh; radiusNodes: number; metric: RangeMetric }>>
  > = {
    work: new Map(),
    defence: new Map(),
    blessing: new Map(),
  };
  private readonly seenRanges: Readonly<Record<RangeRingKind, Set<number>>> = {
    work: new Set(),
    defence: new Set(),
    blessing: new Set(),
  };
  /** Reused per-frame scratch of ids drawn this frame (one per pool; avoids a per-frame allocation). */
  private readonly seen = new Set<number>();
  private readonly specs = new WeakMap<
    Graphics,
    SelectionEllipse & { zoom: number; weight: number; color: number }
  >();

  /** Reconcile selected entities, work flags, range circles and the member indicated by the group HUD. */
  draw(
    frame: SelectionFrame,
    selected: ReadonlySet<number>,
    flagged: ReadonlySet<number> = NO_IDS,
    ranges: readonly RangeRing[] = NO_RANGES,
    focused: ReadonlySet<number> = NO_IDS,
  ): void {
    const style = frame.selectionStyle ?? DEFAULT_SELECTION_STYLE;
    const spriteEffect = style === 'outline' || style === 'pulse';
    this.reconcile(this.rings, this.seen, spriteEffect ? NO_IDS : selected, frame, 'selection', flagged);
    this.reconcileRanges(ranges, frame);
    this.reconcile(this.focusRings, this.seenFocus, focused, frame, 'focus');
  }

  /** Reconcile the range circles: one flat ground ellipse per shown range, retiring the rest. */
  private reconcileRanges(ranges: readonly RangeRing[], frame: SelectionFrame): void {
    for (const kind of RANGE_RING_KINDS) this.seenRanges[kind].clear();
    for (const range of ranges) {
      const ent = entityById(frame.snapshot, range.entity);
      if (ent === undefined) continue;
      const pos = readPosition(ent.components, frame.snapshot.tick);
      if (pos === null) continue;
      const s = feetAnchor(
        range.kind === 'blessing' ? undefined : frame.drawn,
        range.entity,
        pos,
        frame.elevation,
      );
      const pool = this.rangeRings[range.kind];
      let held = pool.get(range.entity);
      if (held === undefined || held.radiusNodes !== range.radiusNodes || held.metric !== range.metric) {
        held?.g.destroy();
        const g = mintRangeRing(range.radiusNodes, range.metric, range.kind);
        this.container.addChild(g);
        held = { g, radiusNodes: range.radiusNodes, metric: range.metric };
        pool.set(range.entity, held);
      }
      held.g.position.set(s.x, s.y);
      this.seenRanges[range.kind].add(range.entity);
    }
    for (const kind of RANGE_RING_KINDS) {
      retireUndrawn(this.rangeRings[kind], this.seenRanges[kind], (held) => held.g.destroy());
    }
  }

  /** Reconcile one ring pool to `ids`: place/move a ring under each present entity, retire the rest. */
  private reconcile(
    pool: Map<number, Graphics>,
    seen: Set<number>,
    ids: ReadonlySet<number>,
    frame: SelectionFrame,
    unitStyle: 'selection' | 'focus',
    excluded: ReadonlySet<number> = NO_IDS,
  ): void {
    seen.clear();
    for (const id of ids) {
      if (excluded.has(id)) continue;
      const ent = entityById(frame.snapshot, id);
      if (ent === undefined) continue;
      const pos = readPosition(ent.components, frame.snapshot.tick);
      if (pos === null) continue;
      const s = feetAnchor(frame.drawn, id, pos, frame.elevation);
      const kind = classify(ent.components);
      const green = (frame.selectionStyle ?? DEFAULT_SELECTION_STYLE) === 'ring-green';
      const weight = green ? 1.3 : 1;
      const ringColor = green ? 0x66ff66 : RING_COLOR;
      const zoom = frame.zoom ?? 1;
      // A building's and a vehicle's ring fits the drawn sprite; a settler's is the fixed feet ellipse.
      const fitsSprite = kind === 'building' || kind === 'vehicle';
      const spec =
        (fitsSprite ? frame.drawn?.selectionOf?.(id) : undefined) ??
        selectionEllipseOf(
          fitsSprite ? 'sprite' : kind === 'settler' ? 'settler' : 'creature',
          fitsSprite ? frame.drawn?.boundsOf(id) : undefined,
          s.x,
        );
      let ring = pool.get(id);
      if (ring === undefined) {
        ring = new Graphics();
        this.container.addChild(ring);
        pool.set(id, ring);
      }
      const previous = this.specs.get(ring);
      if (
        previous === undefined ||
        previous.cx !== spec.cx ||
        previous.cy !== spec.cy ||
        previous.rx !== spec.rx ||
        previous.ry !== spec.ry ||
        previous.zoom !== zoom ||
        previous.weight !== weight ||
        previous.color !== ringColor
      ) {
        ring.clear();
        drawUnitSelectionRing(ring, spec, zoom, unitStyle === 'focus', ringColor, weight);
        this.specs.set(ring, { ...spec, zoom, weight, color: ringColor });
      }
      ring.position.set(s.x, s.y);
      seen.add(id);
    }
    // Retire rings not drawn this frame (deselected, or the entity died / left the snapshot).
    retireUndrawn(pool, seen, (ring) => ring.destroy());
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.rings.clear();
    this.focusRings.clear();
    for (const kind of RANGE_RING_KINDS) this.rangeRings[kind].clear();
  }
}
