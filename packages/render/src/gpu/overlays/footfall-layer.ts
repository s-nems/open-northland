import { hexDistanceBetween } from '@open-northland/data';
import {
  entityById,
  type Fixed,
  nodeHxOfPosition,
  nodeHyOfPosition,
  ONE,
  positionXOfNode,
  positionYOfNode,
  type WorldSnapshot,
} from '@open-northland/sim';
import { Container, Sprite } from 'pixi.js';
import {
  DUST_SCALE,
  dustAlpha,
  type FootfallGround,
  type FootfallKind,
  footfallAt,
  MAX_STEP_NODES,
  PRINT_SHOWN_TICKS,
  printAlpha,
  skipsColumnMiddle,
  stepHeadingDegrees,
  stepValency,
  WET_STEP_ALPHA,
  WET_STEP_FOOT_X,
  WET_STEP_FOOT_Y,
  WET_STEP_FRAME_H,
  WET_STEP_FRAME_W,
  WET_STEP_FRAMES,
  WET_STEP_LIFE_TICKS,
  wetStepFrame,
  wetStepStrength,
  wetStepStrip,
} from '../../data/effects/index.js';
import {
  halfCellToScreenX,
  halfCellToScreenY,
  isVisible,
  type Viewport,
} from '../../data/projection/index.js';
import { screenDepth } from '../../data/scene/index.js';
import { readWearsLiveBoots } from '../../data/scene/snapshot-readers/index.js';
import { readPosition } from '../../data/snapshot/index.js';
import { type ParticleRef, particleFrame } from '../../data/sprites/index.js';
import { type ElevationField, terrainLiftAtNode } from '../../data/terrain/index.js';
import type { DrawnWalker } from '../sprite-pool/index.js';
import { layeredLayerFor } from '../sprite-pool/layers/layered.js';
import { PaintedSheet } from '../textures/painted-sheet.js';
import type { SpriteSheet } from '../textures/sprite-sheet.js';
import type { TextureCache } from '../textures/texture-cache.js';
import { worldBatched } from '../world-batch/batcher.js';

/** One frame's inputs: the pool's drawn walkers and the clock and cull box the marks draw by. */
export interface FootfallFrame {
  readonly snapshot: WorldSnapshot;
  readonly walkers: readonly DrawnWalker[];
  /** Whether a road runs over a node: a step onto one leaves nothing. */
  readonly roadAt: (hx: number, hy: number) => boolean;
  /** The rain wetness 0..1 the ground shows at a node. */
  readonly wetAt: (hx: number, hy: number) => number;
  readonly elevation: ElevationField;
  readonly viewport: Viewport;
  /** Interpolated render clock, `tick + alpha`. */
  readonly renderTime: number;
}

/** A tracked walker: its nearest node at the last sighting and the step it is finishing, if any. */
interface WalkerSteps {
  hx: number;
  hy: number;
  /** The node the step came from; the step's node is `hx, hy`. */
  fromHx: number;
  fromHy: number;
  stepping: boolean;
}

/** How near, per position axis, a walker counts as standing on the node it steps onto: an eighth of an
 *  east-west node step. */
const ON_NODE_TOLERANCE = ONE / 16;

/** The byte the world batch packs a sprite's opacity into: the levels a fade can show. */
const ALPHA_LEVELS = 255;
const NO_ALPHA_LEVEL = -1;
const NO_BOB = -1;

/** A mark's kind: what the ground or the boots leave, or the splash of a step on rain-wet ground. */
type MarkKind = FootfallKind | 'splash';

interface Footfall {
  readonly kind: MarkKind;
  /** A splash's strength 0..1 by the ground's wetness; 1 for every other mark. */
  readonly strength: number;
  readonly hx: number;
  readonly hy: number;
  readonly valency: number;
  readonly tick: number;
  /** The node's lifted screen point and the dust's paint depth, fixed for the mark's life. */
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  /** The mark's sprite, minted when it first draws on screen. */
  node: Sprite | undefined;
  /** The opacity byte and the frame `node` was last dressed with. */
  alphaLevel: number;
  bob: number;
}

/**
 * The prints and dust the drawn walkers leave as they step from node to node (`data/effects/footfall.ts`).
 * Prints lie in a ground container under the fog and every sprite, as the original draws them first; the
 * dust rises in the depth-sorted sprite layer. A step is seen by comparing each drawn walker's nearest
 * node across snapshots, so the work follows the walkers on screen; one off screen leaves none.
 *
 * Original behavior: a mark is raised on the node a human reaches, a road leaving nothing, and the dust
 * plays its frames once, a tick each. A human in live boots also kicks up dust on every step, on any
 * ground and road, whatever its age or tribe; on sand an adult so shod raises two. The dust's slow drift
 * and five-unit start height are left out (approximation).
 *
 * Our addition: on rain-wet ground every human's step leaves a splash (`data/effects/wet-step.ts`) in
 * the ground slot and raises no dust, roads included; snow keeps its print and takes no splash.
 */
export class FootfallLayer {
  readonly container = new Container();
  private ground: FootfallGround | null = null;
  /** Each tracked walker's node at its last sighting, updated in place. */
  private readonly lastNode = new Map<number, WalkerSteps>();
  private readonly walking = new Set<number>();
  private readonly marks: Footfall[] = [];
  private lastSnapshot: WorldSnapshot | undefined;
  /** The layer lookup's argument, reused across marks. */
  private readonly lookup = { layer: '', bob: 0 };
  private readonly splashes = new PaintedSheet(() => ({
    pixels: wetStepStrip(),
    frameWidth: WET_STEP_FRAME_W,
    frameHeight: WET_STEP_FRAME_H,
    columns: WET_STEP_FRAMES,
    scaleMode: 'nearest',
  }));

  constructor(
    private readonly spriteLayer: Container,
    private readonly textures: TextureCache,
    /** Undefined, or a sheet with no footfall binding, draws nothing. */
    private readonly sheet: SpriteSheet | undefined,
  ) {}

  /** The map's footfall per cell; `null` leaves no step a mark of its ground. */
  setGround(ground: FootfallGround | null): void {
    this.ground = ground;
    this.lastNode.clear();
    this.dropMarks();
  }

  draw(frame: FootfallFrame): void {
    const binding = this.sheet?.bindings.footfall;
    this.track(frame, this.ground);
    for (const mark of this.marks) {
      if (mark.kind === 'splash') {
        this.placeSplash(mark, frame);
        continue;
      }
      const ref = binding?.[mark.kind];
      if (ref !== undefined) this.place(mark, mark.kind, ref, frame);
    }
  }

  destroy(): void {
    this.dropMarks();
    this.splashes.destroy();
    this.container.destroy({ children: true });
  }

  private dropMarks(): void {
    for (const mark of this.marks) mark.node?.destroy();
    this.marks.length = 0;
  }

  /** Raise a mark for every drawn walker that reached a new node since the last snapshot, and drop the
   *  marks that are gone. A walker's nearest node turns at half a step, so the step is held until the
   *  walker stands on its node, or turns to the next one, and its mark falls under the foot. */
  private track(frame: FootfallFrame, ground: FootfallGround | null): void {
    const snapshot = frame.snapshot;
    if (snapshot === this.lastSnapshot) return;
    const tick = snapshot.tick;
    // Nobody walks while the clock stands: the map editor placed the person anew, or built another world.
    const placed = tick === this.lastSnapshot?.tick;
    this.lastSnapshot = snapshot;
    this.dropExpired(tick);
    this.walking.clear();
    for (const walker of frame.walkers) {
      const ref = walker.ref;
      const components = entityById(snapshot, ref)?.components;
      if (components === undefined || !('Person' in components)) continue;
      const position = readPosition(components, tick);
      if (position === null) continue;
      const x = position.x as Fixed;
      const y = position.y as Fixed;
      const hx = nodeHxOfPosition(x, y);
      const hy = nodeHyOfPosition(x, y);
      this.walking.add(ref);
      const steps = this.lastNode.get(ref);
      if (steps === undefined) {
        this.lastNode.set(ref, { hx, hy, fromHx: hx, fromHy: hy, stepping: false });
        continue;
      }
      if (steps.hx !== hx || steps.hy !== hy) {
        if (placed) steps.stepping = false;
        // The middle row of a column step is passed over, never reached: the step runs on to (hx, hy).
        else if (!steps.stepping || !skipsColumnMiddle(steps.fromHx, steps.fromHy, steps.hy, hx, hy)) {
          if (steps.stepping) this.land(steps, walker.marksGround, components, frame, ground, tick);
          steps.stepping = hexDistanceBetween(steps.hx, steps.hy, hx, hy) <= MAX_STEP_NODES;
          steps.fromHx = steps.hx;
          steps.fromHy = steps.hy;
        }
        steps.hx = hx;
        steps.hy = hy;
      }
      if (
        steps.stepping &&
        Math.abs(x - positionXOfNode(hx, hy)) <= ON_NODE_TOLERANCE &&
        Math.abs(y - positionYOfNode(hy)) <= ON_NODE_TOLERANCE
      )
        this.land(steps, walker.marksGround, components, frame, ground, tick);
    }
    for (const ref of this.lastNode.keys()) if (!this.walking.has(ref)) this.lastNode.delete(ref);
  }

  /** Mark the node a step lands on: a splash on wet ground or else the boots' dust, then the ground's
   *  print or dust. */
  private land(
    steps: WalkerSteps,
    marksGround: boolean,
    components: Readonly<Record<string, unknown>>,
    frame: FootfallFrame,
    ground: FootfallGround | null,
    tick: number,
  ): void {
    steps.stepping = false;
    const { fromHx, fromHy, hx, hy } = steps;
    const kind = ground === null ? undefined : footfallAt(ground, hx, hy);
    const splash = wetStepStrength(frame.wetAt(hx, hy));
    if (splash > 0) {
      if (kind !== 'snowSteps') this.raise('splash', hx, hy, 0, tick, frame.elevation, splash);
    } else if (readWearsLiveBoots(components)) this.raise('dust', hx, hy, 0, tick, frame.elevation);
    if (!marksGround || frame.roadAt(hx, hy)) return;
    if (kind === undefined || (kind === 'dust' && splash > 0)) return;
    const ref = this.sheet?.bindings.footfall?.[kind];
    if (ref === undefined) return;
    const count = ref.valencies.length;
    const valency = stepValency(stepHeadingDegrees(fromHx, fromHy, hx, hy), count);
    this.raise(kind, hx, hy, valency, tick, frame.elevation);
  }

  private raise(
    kind: MarkKind,
    hx: number,
    hy: number,
    valency: number,
    tick: number,
    elevation: ElevationField,
    strength = 1,
  ): void {
    const x = halfCellToScreenX(hx, hy);
    const groundY = halfCellToScreenY(hy);
    const y = groundY - terrainLiftAtNode(elevation, hx, hy);
    const depth = screenDepth(x, groundY, 'projectile');
    this.marks.push({
      kind,
      strength,
      hx,
      hy,
      valency,
      tick,
      x,
      y,
      depth,
      node: undefined,
      alphaLevel: NO_ALPHA_LEVEL,
      bob: NO_BOB,
    });
  }

  /** Drop the marks whose life is over with their sprites, compacting the list in place. */
  private dropExpired(tick: number): void {
    let kept = 0;
    for (const mark of this.marks) {
      if (tick - mark.tick < lifeOf(mark, this.sheet)) this.marks[kept++] = mark;
      else mark.node?.destroy();
    }
    this.marks.length = kept;
  }

  /** Draw a splash's frame for its age; every other node's splash mirrors, so a column of walkers varies. */
  private placeSplash(mark: Footfall, frame: FootfallFrame): void {
    const index = wetStepFrame(frame.renderTime - mark.tick);
    let node = mark.node;
    if (index < 0 || !isVisible(frame.viewport, mark.x, mark.y)) {
      if (node !== undefined) node.visible = false;
      return;
    }
    if (node === undefined) {
      node = worldBatched(new Sprite());
      node.anchor.set(WET_STEP_FOOT_X / WET_STEP_FRAME_W, WET_STEP_FOOT_Y / WET_STEP_FRAME_H);
      node.position.set(mark.x, mark.y);
      node.scale.x = ((mark.hx + mark.hy) & 1) === 0 ? 1 : -1;
      node.alpha = WET_STEP_ALPHA * mark.strength;
      this.container.addChild(node);
      mark.node = node;
    }
    if (index !== mark.bob) {
      node.texture = this.splashes.frame(index);
      mark.bob = index;
    }
    node.visible = true;
  }

  private place(mark: Footfall, kind: FootfallKind, ref: ParticleRef, frame: FootfallFrame): void {
    const age = frame.renderTime - mark.tick;
    const print = kind !== 'dust';
    const alpha = print ? printAlpha(age) : dustAlpha(age, lifeOf(mark, this.sheet));
    let node = mark.node;
    if (alpha <= 0 || !isVisible(frame.viewport, mark.x, mark.y)) {
      if (node !== undefined) node.visible = false;
      return;
    }
    // A print's frame never changes, so its sprite is dressed once; the dust turns a frame a tick.
    let bob = mark.bob;
    if (node === undefined || !print)
      bob = (print ? particleFrame(ref, 0, mark.valency) : particleFrame(ref, age)) ?? NO_BOB;
    if (bob !== mark.bob || node === undefined) {
      const sheet = this.sheet;
      this.lookup.layer = ref.layer;
      this.lookup.bob = bob;
      const resolved =
        bob === NO_BOB || sheet === undefined ? null : layeredLayerFor(sheet, 'projectile', this.lookup);
      if (resolved === null) {
        if (node !== undefined) node.visible = false;
        return;
      }
      if (node === undefined) {
        node = worldBatched(new Sprite());
        (print ? this.container : this.spriteLayer).addChild(node);
        mark.node = node;
        if (!print) node.zIndex = mark.depth;
      }
      node.texture = this.textures.get(resolved.source, resolved.frame);
      const scale = print ? resolved.scale : resolved.scale * DUST_SCALE;
      node.scale.set(scale);
      node.position.set(mark.x + resolved.frame.offsetX * scale, mark.y + resolved.frame.offsetY * scale);
      mark.bob = bob;
    }
    // The batch draws the opacity as a byte, so a fade within one level writes nothing.
    const level = (alpha * ALPHA_LEVELS) | 0;
    if (level !== mark.alphaLevel) {
      node.alpha = alpha;
      mark.alphaLevel = level;
    }
    node.visible = true;
  }
}

/** Ticks a mark stays: a print its shown life, the dust its frames once, a splash its own life. */
function lifeOf(mark: Footfall, sheet: SpriteSheet | undefined): number {
  if (mark.kind === 'splash') return WET_STEP_LIFE_TICKS;
  if (mark.kind !== 'dust') return PRINT_SHOWN_TICKS;
  return sheet?.bindings.footfall?.dust?.valencies[0]?.length ?? 0;
}
