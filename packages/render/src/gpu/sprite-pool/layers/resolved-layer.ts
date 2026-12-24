import type { TextureSource } from 'pixi.js';
import type { AtlasFrame, BuildTimeSheet } from '../../../data/sprites/index.js';
import type { GroundFootPart } from '../../ground-foot/index.js';
import type { ClothWind } from '../../sway/cloth-wind.js';

/** A plain layer drawn `by` times as long along the screen direction `along` (radians, y down) and
 *  `across` times as wide across it, about the middle of its frame. */
export interface LayerStretch {
  readonly along: number;
  readonly by: number;
  readonly across: number;
}

/** One resolved atlas layer to draw: which source page, which frame rect, at what scale.
 *  `atlasW`/`atlasH` are the source sheet's pixel size, needed only by a vehicle's paletted mesh, which
 *  samples its atlas by UV. */
export interface ResolvedLayer {
  readonly source: TextureSource;
  readonly frame: AtlasFrame;
  readonly scale: number;
  /** Per-instance offset from the entity anchor in world pixels, used by independently moving swarms. */
  readonly dx?: number;
  readonly dy?: number;
  /** The record this one draws at its own `dx`/`dy`, every other field equal: a sprite that last bound
   *  another record moved from the same one only needs placing. */
  readonly movedFrom?: ResolvedLayer;
  readonly shear?: number;
  readonly stretch?: LayerStretch;
  /** A frame of a looping landscape record: the entity re-presents on every tick though its item holds
   *  still. */
  readonly clocked?: true;
  /** Wind through the layer's cloth pixels; a vehicle's paletted mesh only. */
  readonly cloth?: ClothWind;
  readonly atlasW?: number;
  readonly atlasH?: number;
  /** Construction reveal fraction, 0..1 of `builtPct/100`, present only on an under-construction
   *  building's stage stack. */
  readonly reveal?: number;
  /** The atlas's build-progress time sheet, when the loaded layer carries one; enables the per-pixel
   *  reveal. */
  readonly times?: BuildTimeSheet;
  /** The construction stage's `[fromPct, toPct]` progress window, mapping eased progress into this
   *  stage's own threshold scale. */
  readonly revealWindow?: readonly [number, number];
  /** Opacity of a plain layer or a paletted quad, 0..1; absent means opaque. */
  readonly alpha?: number;
  /** Fades from opaque at this build progress (a whole percent) to clear at 100: an upgrade site's old
   *  body giving way to the next tier rising around it. */
  readonly fadeOutFromPct?: number;
  /** A site's finished body, bound at zero {@link alpha} so that only its selection outline shows: the
   *  hover and the selection trace the building the site becomes. Always also {@link boundsExempt}. */
  readonly outlineOnly?: true;
  /** Excluded from the entity's stamped bounds: a building's animated state overlay (the mill's rotor)
   *  breathes in size and offset per frame and must not move the box. It still draws and still
   *  pixel-hit-tests. */
  readonly boundsExempt?: boolean;
  /** A building's door standing open, drawn over the doorway of its body. */
  readonly openDoor?: true;
  /**
   * A cast-shadow layer: always also {@link boundsExempt}, and additionally excluded from the pixel hit
   * test, since clicking the darkened ground beside a caster must not select it.
   */
  readonly shadow?: true;
  /** A {@link shadow} whose frame's own palette indices are its build-time thresholds: a construction
   *  stage's shadow, drawn through {@link reveal} and {@link revealWindow} like its stage, and not at all
   *  where its page holds no indices. */
  readonly timedShadow?: true;
  /**
   * A {@link shadow} layer drawn from the caster's own body frame rather than an authored silhouette
   * atlas: the binder projects it onto the ground instead of printing it upright. Drawn only while the
   * shadow enhancement is on, so the frame's art never reaches the screen unprojected.
   */
  readonly cast?: true;
  /** Projection origin above/below the entity anchor, in scaled world pixels. Absent means 0. */
  readonly castOriginY?: number;
  /**
   * Rows of a {@link cast} layer's frame to keep, counted from its top. Present only on a character's
   * head overlay, where it drops the rows that project onto ground the body's own cast already covers.
   */
  readonly castRows?: number;
  /** A character's authored `_s` foot blob, drawn only while the shadow enhancement is off: with it on,
   *  the {@link cast} is that character's shadow. */
  readonly castReplaced?: true;
  /** The layer's part in setting its body frame's foot into the ground. A shade is also a {@link shadow};
   *  a shade and a cover are also {@link boundsExempt}. Each draws as the original where the ground is
   *  unknown or the art stands on no ground line. */
  readonly groundFoot?: GroundFootPart;
  /** Which strip of its overlay a shade or a cover draws; the strips together draw the whole overlay. */
  readonly footStrip?: number;
  /** A settler's head overlay, which the paletted path reads through the LUT's head row. */
  readonly head?: true;
  /** A glow copy of a paletted character layer: its coverage drawn flat in the owner's glow colour at
   *  this opacity (0..1), under the body. Always also {@link boundsExempt}. */
  readonly glow?: number;
}

const NO_LAYERS: readonly ResolvedLayer[] = [];

/** A {@link ResolvedLayer.movedFrom} copy, rewritten in place by each resolve that draws it. */
type MovedLayer = { -readonly [K in keyof ResolvedLayer]: ResolvedLayer[K] };

/**
 * A resolve's output list, refilled every frame without reallocating: emptying a JS array by
 * `length = 0` releases its backing store, so this overwrites the last resolve's entries by index and
 * trims only the tail.
 */
export class LayerBuffer {
  private readonly layers: ResolvedLayer[] = [];
  private count = 0;
  /** Per base record, its moved copies by their order among that base's copies in one resolve. */
  private readonly moved = new Map<ResolvedLayer, MovedLayer[]>();

  get length(): number {
    return this.count;
  }

  reset(): void {
    this.count = 0;
  }

  push(layer: ResolvedLayer): void {
    this.layers[this.count++] = layer;
  }

  /**
   * Push `base` drawn at its own offset `(dx, dy)` as the `nth` copy of it this resolve. The copy is this
   * buffer's for good and is rewritten in place, so it keeps its identity while its base holds and
   * changes it with the base; a sprite that bound it reads the change through `movedFrom`.
   */
  pushMoved(base: ResolvedLayer, nth: number, dx: number, dy: number): void {
    let copies = this.moved.get(base);
    if (copies === undefined) {
      copies = [];
      this.moved.set(base, copies);
    }
    let copy = copies[nth];
    if (copy === undefined) {
      copy = { ...base, dx, dy, movedFrom: base };
      copies[nth] = copy;
    } else {
      copy.dx = dx;
      copy.dy = dy;
    }
    this.push(copy);
  }

  /** The layers pushed since {@link reset}, valid until the next one. An empty resolve returns a shared
   *  list so the buffer keeps its storage. */
  finish(): readonly ResolvedLayer[] {
    if (this.count === 0) return NO_LAYERS;
    // A length write is a runtime call even when it changes nothing.
    if (this.layers.length !== this.count) this.layers.length = this.count;
    return this.layers;
  }
}
