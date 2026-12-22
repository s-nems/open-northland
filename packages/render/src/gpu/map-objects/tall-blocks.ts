import { FOG_STATE } from '@open-northland/sim';
import { type Container, Sprite, type Texture } from 'pixi.js';
import { fogGhostTint } from '../../data/fog/index.js';
import {
  aabbIntersects,
  depthKey,
  isVisible,
  screenToCell,
  type Viewport,
} from '../../data/projection/index.js';
import { drawPassDepth, SHADOW_DEPTH_EPS } from '../../data/scene/index.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import { FULL_DETAIL, type ViewDetail } from '../../data/view-detail.js';
import type { WindSway } from '../../data/weather/climate.js';
import {
  type BloodSurface,
  BloodSurfaceSprite,
  bloodSurface,
  detachBloodSurface,
} from '../blood/surface-sprite.js';
import { FOOT_OVERLAY_STRIPS, type GroundFootPart } from '../ground-foot/index.js';
import { SelectionSprite } from '../selection/sprite-effect.js';
import type { GhostOccluder } from '../sprite-pool/occlusion.js';
import type { EntityBounds } from '../sprite-pool/pooled-entity.js';
import { castShadowShear, setVegetationShear, vegetationShear } from '../sway/vegetation.js';
import type { TextureCache } from '../textures/texture-cache.js';
import { worldBatched } from '../world-batch/batcher.js';
import {
  activeSway,
  type MapObjectSprite,
  objectFrameAt,
  objectFrameIndexAt,
  objectSpriteColour,
} from './map-object-sprite.js';

/** A grounded object's ground shade sorts under its cast shadow, and the cover over its foot one mark over
 *  its body: each clear of `depthKey`'s x tiebreak, so nothing on the same row slips between, and under
 *  one whole paint step, so neither crosses a kind boundary. */
const GROUND_SHADE_DEPTH_EPS = 1.5 * SHADOW_DEPTH_EPS;
const FOOT_COVER_DEPTH_EPS = SHADOW_DEPTH_EPS;
/** The overlays' tint on watched and on explored ground: their colours already carry the ground's
 *  brightness, so only the fog dims them. */
const WATCHED_OVERLAY_TINT = 0xffffff;
/** The tint a sprite is made with: none. */
const NEW_SPRITE_TINT = 0xffffff;
const GHOST_OVERLAY_TINT = fogGhostTint(WATCHED_OVERLAY_TINT);

/**
 * The tall landscape objects - anything that occludes a settler: pooled sprites in the renderer's shared
 * entity layer, depth-sorted against entities by their feet anchor inside their draw pass. A member takes
 * its sprites when a view shows it and hands them back when it leaves the view, so the sprites follow
 * the screen rather than every object a view ever showed.
 */

interface PooledObject {
  readonly obj: MapObjectSprite;
  /** Null until minted on first visibility. */
  sprite: BloodSurfaceSprite | null;
  /** The cast-shadow twin, minted with {@link sprite} only when the object carries shadow frames. */
  shadowSprite: Sprite | null;
  /** A {@link MapObjectSprite.grounded} object's ground shade strips, then its foot cover strips, minted
   *  with {@link sprite}; empty otherwise. */
  overlaySprites: Sprite[];
  attached: boolean;
  /** The undimmed tint, computed at mint so the per-frame fog grading picks between two cached
   *  colours instead of recomputing. */
  baseTint: number;
  /** The explored-ground dim of {@link baseTint}. */
  ghostTint: number;
  /** Whether the last bound frame was picked on the live clock or the frozen one; a flip rebinds once
   *  even mid-animation-tick. */
  lastWatched: boolean;
  /** The painter depth the sprite sorts at, fixed at mint: the feet anchor's row, never the lift. */
  depth: number;
  /** The tick the bound pose was picked on, which the occluder's bounds answer from; a pose
   *  that failed to bind keeps the tick of the pose still drawn. */
  boundTick: number;
  /** The ghost scan's candidate for this member, minted with the sprite and restamped per update. */
  occluder: TallOccluder | undefined;
  /** The blood its body carried when it handed its sprites back, to carry again once shown. */
  blood: BloodSurface | undefined;
}

/** Whether a blood surface holds a stain. */
const stained = (surface: BloodSurface): boolean => surface.packed.some((value) => value !== 0);

/**
 * One block of tall map objects, AABB-culled as a whole before its members are point-tested, so the
 * per-frame cull cost tracks the visible blocks rather than the map.
 */
interface TallBlock {
  readonly key: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  readonly objects: PooledObject[];
  /** How many members are currently attached - lets an off-screen block skip its detach scan. */
  attachedCount: number;
}

/** A drawn tall object the night lights by its openings. */
export interface LitMember {
  readonly body: SelectionSprite;
  /** Whether the viewer sees the ground it stands on, not only remembers it. */
  readonly watched: boolean;
}

/** World px a held box may exceed the view by beyond its slack, for the rounding of the boxes' sums. */
const HOLD_FIT_TOLERANCE = 1;
/** Updates a view must stand still before the held members go: a drag pan leaves a frame or two
 *  without a move whenever the pointer reports slower than the screen draws. */
const HOLD_RELEASE_STILL_UPDATES = 30;

const EMPTY_BOX = {
  minX: Number.POSITIVE_INFINITY,
  minY: Number.POSITIVE_INFINITY,
  maxX: Number.NEGATIVE_INFINITY,
  maxY: Number.NEGATIVE_INFINITY,
} as const;

/** Refit the cull box to the members left: it covers only the feet anchors, never the sprite extents. */
function fitBox(block: TallBlock): void {
  let { minX, minY, maxX, maxY } = EMPTY_BOX;
  for (const { obj } of block.objects) {
    minX = Math.min(minX, obj.x);
    minY = Math.min(minY, obj.y);
    maxX = Math.max(maxX, obj.x);
    maxY = Math.max(maxY, obj.y);
  }
  block.minX = minX;
  block.minY = minY;
  block.maxX = maxX;
  block.maxY = maxY;
}

/** A member of `obj` whose sprites mint on its first visible update. */
function unminted(obj: MapObjectSprite): PooledObject {
  return {
    obj,
    sprite: null,
    shadowSprite: null,
    overlaySprites: [],
    attached: false,
    baseTint: 0xffffff,
    ghostTint: 0xffffff,
    lastWatched: true,
    depth: 0,
    boundTick: 0,
    occluder: undefined,
    blood: undefined,
  };
}

/** Show an overlay at the body's `(x, y)`, or hide it without one. */
function placeOverlay(overlay: Sprite, texture: Texture | null, x: number, y: number): void {
  overlay.visible = texture !== null;
  if (texture === null) return;
  overlay.texture = texture;
  overlay.position.set(x, y);
}

/**
 * One tall member as the occlusion ghost scan's static occluder: its bound pose answers the bounds, and
 * its sprite is the art the ghosts' clip copies. The entry mints once per member and restamps its fields per update, since
 * the scan walks it as a plain {@link GhostOccluder} - the box lives on, so a frame allocates none.
 */
class TallOccluder implements GhostOccluder {
  /** The painter depth the pose sorts at, restamped from the member's minted key. */
  depth = 0;
  /** The tick the member's pose bound on: the live clock while watched, the frozen one for a ghost. */
  tick = 0;
  /** The bound pose's box, restamped in place; valid while {@link boxed}. Mutable, since an
   *  {@link EntityBounds} stamps itself readonly. */
  private readonly box: { minX: number; minY: number; maxX: number; maxY: number } = {
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
  };
  private boxed = false;

  constructor(private readonly po: PooledObject) {}

  /** The member's object record, which the occluder reads its pose through. */
  private get obj(): MapObjectSprite {
    return this.po.obj;
  }

  bounds(): EntityBounds | undefined {
    return this.boxed ? this.box : undefined;
  }

  body(): Sprite | undefined {
    const sprite = this.po.sprite;
    return sprite === null || sprite.destroyed ? undefined : sprite;
  }

  setFade(alpha: number | undefined): void {
    // The body and its cast shadow fade together; the grounded foot overlays belong to ground-pass
    // objects, which never sort as occluders and never reach here.
    const a = alpha ?? 1;
    if (this.po.sprite !== null) this.po.sprite.alpha = a;
    if (this.po.shadowSprite !== null) this.po.shadowSprite.alpha = a;
  }

  /** Restamp the box from the pose bound at {@link tick}, as {@link mapObjectBounds} places it. */
  restamp(): void {
    const frame = objectFrameAt(this.obj, this.tick);
    this.boxed = frame !== undefined;
    if (frame === undefined) return;
    this.box.minX = this.obj.x + frame.offsetX * this.obj.scale;
    this.box.minY = this.obj.y - (this.obj.lift ?? 0) + frame.offsetY * this.obj.scale;
    this.box.maxX = this.box.minX + frame.width * this.obj.scale;
    this.box.maxY = this.box.minY + frame.height * this.obj.scale;
  }
}

export class TallObjectLayer {
  private readonly blocks = new Map<string, TallBlock>();
  /** Which block holds each object, so {@link remove} does not scan every block. */
  private blockByObject = new Map<MapObjectSprite, TallBlock>();
  /** The animation tick the tall-object frames were last refreshed for. */
  private lastAnimTick = -1;
  private lastMotionTime = -1;
  private lastEnvironmentMotion = false;
  private lastDetail: ViewDetail = FULL_DETAIL;
  private lastWind: WindSway | undefined;
  private lastTextureRevision = -1;
  private lastFogEpoch: number | undefined;
  private lastCollectOccluders = false;
  /** A member was built, removed or replaced since the last update that ran the members. */
  private membersChanged = true;
  /** The box members attach within while the view moves inside it; see {@link hold}. */
  private readonly held = { ...EMPTY_BOX };
  /** The cull box of the last update, which tells a view that stood still, and for how many updates. */
  private readonly lastView = { ...EMPTY_BOX };
  private stillUpdates = 0;
  /** World px {@link held} reaches past the cull box when the view leaves it. */
  private holdSlack = 0;
  /** The visible members of the last {@link update} as the ghost scan's static occluder candidates,
   *  trimmed to the visible count each update; the scan reads it off the frame. */
  readonly occluders: GhostOccluder[] = [];
  private occluderCount = 0;
  /** The sprites members handed back on leaving the view, for the next members a view shows: bodies,
   *  and the plain sprites of cast shadows and grounded overlays. */
  private readonly spareBodies: BloodSurfaceSprite[] = [];
  private readonly spareSprites: Sprite[] = [];
  /** The bodies of the members the night lights by their openings: such a sprite carries the lit mask
   *  share a plain body has no field for, so they have spares of their own. */
  private readonly litMembers = new Map<MapObjectSprite, LitMember>();
  private readonly spareLitBodies: SelectionSprite[] = [];

  /** Tall objects attach to `spriteLayer` so they interleave with entities in one painter order. */
  constructor(
    private readonly spriteLayer: Container,
    private readonly textures: TextureCache,
  ) {}

  /** Build the AABB-culled blocks from the tall placements grouped by chunk key. */
  build(tallByBlock: Map<string, MapObjectSprite[]>): void {
    for (const [key, block] of tallByBlock) {
      let tall = this.blocks.get(key);
      if (tall === undefined) {
        tall = { key, ...EMPTY_BOX, objects: [], attachedCount: 0 };
        this.blocks.set(key, tall);
      }
      tall.objects.push(...block.map(unminted));
      for (const obj of block) this.blockByObject.set(obj, tall);
      fitBox(tall);
    }
    this.membersChanged = true;
  }

  /**
   * Let a member stay attached while its anchor lies within `slack` world px past the cull box's left or
   * right edge: a row-sorted depth band spans the view's width, so a member attached at a side rebuilds
   * the band it sorts into, and a sideways pan would rebuild most bands every frame; held, the members
   * there attach and detach once per `slack` of travel. Past the top and bottom the bands are the view's
   * own, and holding there would only add bands to draw. A held member off the cull box draws nothing on
   * screen: the box's margin covers the tallest object. 0 attaches exactly the members the box holds.
   */
  setHoldSlack(slack: number): void {
    this.holdSlack = slack;
  }

  /** Whether members past the last update's cull box are held, which the next still view lets go. */
  get holding(): boolean {
    return this.held.minX < this.lastView.minX || this.held.maxX > this.lastView.maxX;
  }

  /**
   * Take one tall object out of the built blocks, detaching it and handing its sprites back. Returns
   * whether the object was a tall one, so the caller can try the decor half when it was not.
   * O(block members), and only on the first-touch handover.
   */
  remove(obj: MapObjectSprite): boolean {
    const block = this.blockByObject.get(obj);
    if (block === undefined) return false;
    this.blockByObject.delete(obj);
    this.membersChanged = true;
    const i = block.objects.findIndex((po) => po.obj === obj);
    const po = block.objects[i];
    if (po === undefined) return true;
    this.release(block, po);
    block.objects.splice(i, 1);
    if (block.objects.length === 0) this.blocks.delete(block.key);
    else fitBox(block);
    return true;
  }

  /**
   * Put `to` in the place of the tall object `from` in its block, where a build from `to` would hold
   * it; `to` stands at `from`'s feet. Its sprites mint anew on the next update that shows it. False
   * when `from` is not a tall object.
   */
  replace(from: MapObjectSprite, to: MapObjectSprite): boolean {
    const block = this.blockByObject.get(from);
    if (block === undefined) return false;
    this.blockByObject.delete(from);
    this.membersChanged = true;
    const i = block.objects.findIndex((po) => po.obj === from);
    const po = block.objects[i];
    if (po === undefined) return true;
    this.release(block, po);
    block.objects[i] = unminted(to);
    this.blockByObject.set(to, block);
    return true;
  }

  /** Detach a member that leaves the layer and hand its sprites back; its blood goes with it. */
  private release(block: TallBlock, po: PooledObject): void {
    if (this.detach(po)) block.attachedCount--;
    this.spare(po);
    po.blood = undefined;
  }

  /** Detach a member and hand its sprites back to the spares. */
  private detach(po: PooledObject): boolean {
    if (!po.attached || po.sprite === null) return false;
    this.spriteLayer.removeChild(po.sprite);
    if (po.shadowSprite !== null) this.spriteLayer.removeChild(po.shadowSprite);
    for (const overlay of po.overlaySprites) this.spriteLayer.removeChild(overlay);
    po.attached = false;
    this.spare(po);
    return true;
  }

  /** Hand a member's sprites to the spares. A stain on its body stays with the member; an unstained
   *  surface goes with the sprite, whose next member takes it as its own. */
  private spare(po: PooledObject): void {
    const sprite = po.sprite;
    if (sprite === null) return;
    const surface = sprite.bloodSurface;
    if (surface !== undefined && stained(surface)) {
      po.blood = surface;
      detachBloodSurface(sprite);
    }
    // The ghost scan may have faded the pair; a body's tint and shear are bound again with its pose.
    sprite.alpha = 1;
    if (sprite instanceof SelectionSprite) {
      this.litMembers.delete(po.obj);
      sprite.nightLit = 0;
      this.spareLitBodies.push(sprite);
    } else this.spareBodies.push(sprite);
    if (po.shadowSprite !== null) this.sparePlain(po.shadowSprite);
    for (const overlay of po.overlaySprites) this.sparePlain(overlay);
    po.sprite = null;
    po.shadowSprite = null;
    po.overlaySprites.length = 0;
  }

  /** Hand back a cast shadow or an overlay as a new sprite stands: one may next serve as the other,
   *  and neither sets all of the other's state. */
  private sparePlain(sprite: Sprite): void {
    sprite.alpha = 1;
    sprite.tint = NEW_SPRITE_TINT;
    sprite.skew.set(0, 0);
    this.spareSprites.push(sprite);
  }

  /** A spare plain sprite, or a new one, for a cast shadow or an overlay. */
  private plainSprite(): Sprite {
    return this.spareSprites.pop() ?? worldBatched(new Sprite());
  }

  /** `obj` as drawn, a tall object the night lights by its openings; undefined for any other or while no
   *  view shows it. */
  litMember(obj: MapObjectSprite): LitMember | undefined {
    return this.litMembers.get(obj);
  }

  private bodyFor(po: PooledObject): BloodSurfaceSprite {
    const { obj } = po;
    if (obj.light === undefined || obj.light === 'fire')
      return this.spareBodies.pop() ?? worldBatched(new BloodSurfaceSprite());
    const body = this.spareLitBodies.pop() ?? worldBatched(new SelectionSprite());
    this.litMembers.set(obj, {
      body,
      get watched() {
        return po.lastWatched;
      },
    });
    return body;
  }

  private mint(po: PooledObject): BloodSurfaceSprite {
    const obj = po.obj;
    const depth = depthKey(obj.x, obj.y) + drawPassDepth(obj.groundPass === true ? 'ground' : 'sorted');
    po.depth = depth;
    po.occluder ??= new TallOccluder(po);
    const sprite = this.bodyFor(po);
    sprite.scale.set(obj.scale);
    sprite.zIndex = depth;
    po.baseTint = objectSpriteColour(obj);
    po.ghostTint = fogGhostTint(po.baseTint);
    if (obj.shadow !== undefined) {
      // The cast shadow, sorted just under its caster. Its pixels are pre-baked black, which the fog
      // and shading tints multiply to black anyway, so it never re-tints.
      po.shadowSprite = this.plainSprite();
      po.shadowSprite.scale.set(obj.scale);
      po.shadowSprite.zIndex = depth - SHADOW_DEPTH_EPS;
    }
    if (obj.grounded === true) {
      // The strips of one overlay never overlap, so they share its depth.
      for (const zIndex of [depth - GROUND_SHADE_DEPTH_EPS, depth + FOOT_COVER_DEPTH_EPS]) {
        for (let i = 0; i < FOOT_OVERLAY_STRIPS; i++) {
          const overlay = this.plainSprite();
          overlay.scale.set(obj.scale);
          overlay.zIndex = zIndex;
          po.overlaySprites.push(overlay);
        }
      }
    }
    po.sprite = sprite;
    return sprite;
  }

  /** Set a grounded object's pose into the ground: its sunk body and two overlays, placed at the body's
   *  `(x, y)`. Where the foot has no grounding, the body keeps its plain texture and the overlays hide. */
  private bindGrounded(po: PooledObject, sprite: Sprite, frame: AtlasFrame, x: number, y: number): void {
    const { obj, overlaySprites } = po;
    if (overlaySprites.length === 0) return;
    const feetY = obj.y - (obj.lift ?? 0);
    const grounded = (part: GroundFootPart, strip?: number): Texture | null =>
      this.textures.groundedPart(part, obj.source, frame, obj.scale, obj.x, feetY, false, strip);
    sprite.texture = grounded('body') ?? sprite.texture;
    overlaySprites.forEach((overlay, i) => {
      const part = i < FOOT_OVERLAY_STRIPS ? 'shade' : 'cover';
      placeOverlay(overlay, grounded(part, i % FOOT_OVERLAY_STRIPS), x, y);
    });
  }

  /** Bind the pose at `clock` onto a member's sprites. False when that pose has no frame, which
   *  leaves the member untouched. */
  private bindPose(
    po: PooledObject,
    sprite: Sprite,
    clock: number,
    motionTime: number,
    sway: number,
    wind: WindSway | undefined,
    watched: boolean,
  ): boolean {
    const obj = po.obj;
    // A held loop shows its first frame, the one the sprite pool holds a looping node on, so a tree
    // keeps its pose when the pool takes it over.
    const held = !this.lastDetail.motion && obj.once === undefined;
    const frameIndex = held ? 0 : objectFrameIndexAt(obj, clock);
    const frame = obj.frames[frameIndex];
    if (frame === undefined) return false;
    po.boundTick = clock;
    // Draw at the lifted feet; mint's zIndex kept the pre-lift `obj.y`, so depth is still by map row.
    const lift = obj.lift ?? 0;
    sprite.texture = this.textures.get(obj.source, frame);
    const shear = vegetationShear(motionTime, obj.x, obj.y, sway, wind);
    setVegetationShear(sprite, obj.scale, shear);
    sprite.position.set(
      obj.x + (frame.offsetX + frame.offsetY * shear) * obj.scale,
      obj.y - lift + frame.offsetY * obj.scale,
    );
    this.bindGrounded(po, sprite, frame, sprite.position.x, sprite.position.y);
    if (po.shadowSprite !== null && obj.shadow !== undefined) {
      const shadowFrame = obj.shadow.frames[frameIndex];
      // A pose with no silhouette hides it, and a ghost casts none: a memory has no sun on it.
      const casts = watched && shadowFrame !== undefined && this.lastDetail.landscapeShadows;
      po.shadowSprite.visible = casts;
      if (casts) {
        po.shadowSprite.texture = this.textures.getShadow(obj.shadow.source, shadowFrame);
        const shadowShear = castShadowShear(shear, frame.offsetY, shadowFrame.offsetY);
        setVegetationShear(po.shadowSprite, obj.scale, shadowShear);
        po.shadowSprite.position.set(
          obj.x + (shadowFrame.offsetX + shadowFrame.offsetY * shadowShear) * obj.scale,
          obj.y - lift + shadowFrame.offsetY * obj.scale,
        );
      }
    }
    return true;
  }

  /**
   * Advance the tall objects for one frame. An object on unexplored ground is treated exactly like a
   * viewport-culled one: detached, kept pooled for when the fog lifts. On explored ground it draws
   * dimmed with its animation frozen, since a ghost is a memory, not a live feed - and a virgin map
   * object never changes until first worked, so the real object is its own last-seen ghost. A creature
   * leaves no ghost: it draws only while watched.
   */
  update(
    vp: Viewport,
    tick: number,
    fogStateOfCell: ((cellX: number, cellY: number) => number) | undefined,
    motionTime: number,
    environmentMotion: boolean,
    wind?: WindSway,
    detail: ViewDetail = FULL_DETAIL,
    collectOccluders: boolean = false,
    fogEpoch?: number,
  ): void {
    const detailSwitched = detail !== this.lastDetail;
    const animAdvanced = tick !== this.lastAnimTick;
    const motionAdvanced = motionTime !== this.lastMotionTime || wind !== this.lastWind;
    const motionSwitched = environmentMotion !== this.lastEnvironmentMotion;
    const texturesChanged = this.lastTextureRevision !== this.textures.retryRevision;
    // A fog probe without an epoch has no change signal, so it is read on every update.
    const fogChanged =
      fogEpoch !== this.lastFogEpoch || (fogStateOfCell !== undefined && fogEpoch === undefined);
    const heldMoved = this.hold(vp);
    if (
      !heldMoved &&
      !this.membersChanged &&
      !detailSwitched &&
      !animAdvanced &&
      !motionAdvanced &&
      !motionSwitched &&
      !texturesChanged &&
      !fogChanged &&
      collectOccluders === this.lastCollectOccluders
    ) {
      return;
    }
    this.lastDetail = detail;
    const held = this.held;
    this.occluderCount = 0;
    for (const block of this.blocks.values()) {
      if (!aabbIntersects(held, block)) {
        if (block.attachedCount > 0) {
          for (const po of block.objects) this.detach(po);
          block.attachedCount = 0;
        }
        continue;
      }
      for (const po of block.objects) {
        const obj = po.obj;
        // Fog is gated per visual cell, but tall objects sit on half-cell nodes, so the anchor's cell
        // is its screen→cell inverse.
        let fogState: number = FOG_STATE.VISIBLE;
        if (fogStateOfCell !== undefined) {
          const cell = screenToCell(obj.x, obj.y);
          fogState = fogStateOfCell(cell.col, cell.row);
        }
        const hidden =
          fogState === FOG_STATE.UNEXPLORED || (obj.creature === true && fogState !== FOG_STATE.VISIBLE);
        if (hidden || !isVisible(held, obj.x, obj.y)) {
          if (this.detach(po)) block.attachedCount--;
          continue;
        }
        const sprite = po.sprite ?? this.mint(po);
        // Assigned only on change: Pixi's tint setter allocates a Color.shared round-trip even for an
        // unchanged value, and this runs per visible object per frame.
        const watched = fogState === FOG_STATE.VISIBLE;
        const sway = detail.motion ? activeSway(obj, environmentMotion) : undefined;
        const tint = watched ? po.baseTint : po.ghostTint;
        if (sprite.tint !== tint) sprite.tint = tint;
        const overlayTint = watched ? WATCHED_OVERLAY_TINT : GHOST_OVERLAY_TINT;
        for (const overlay of po.overlaySprites) if (overlay.tint !== overlayTint) overlay.tint = overlayTint;
        // The frozen/live pose switches with the tint.
        const rebind =
          !po.attached ||
          texturesChanged ||
          watched !== po.lastWatched ||
          // A tier without landscape motion holds a loop still; a one-shot clip plays on.
          (watched && animAdvanced && obj.frames.length > 1 && (detail.motion || obj.once !== undefined)) ||
          (watched && motionAdvanced && sway !== undefined) ||
          (motionSwitched && obj.environmentSway !== undefined) ||
          // A tier holds a loop, stills a swaying object upright and takes its shadow off.
          (detailSwitched &&
            (obj.frames.length > 1 ||
              obj.shadow !== undefined ||
              obj.sway !== undefined ||
              obj.environmentSway !== undefined));
        // A ghost holds its frozen pose, still air included.
        if (
          rebind &&
          !this.bindPose(
            po,
            sprite,
            watched ? tick : 0,
            watched ? motionTime : 0,
            sway ?? 0,
            watched ? wind : undefined,
            watched,
          )
        ) {
          continue;
        }
        if (rebind) {
          const lift = obj.lift ?? 0;
          bloodSurface(sprite, obj.y, { enabled: watched && obj.creature !== true, lift }, po.blood);
          po.blood = undefined;
        }
        po.lastWatched = watched;
        if (!po.attached) {
          this.spriteLayer.addChild(sprite);
          if (po.shadowSprite !== null) this.spriteLayer.addChild(po.shadowSprite);
          for (const overlay of po.overlaySprites) this.spriteLayer.addChild(overlay);
          po.attached = true;
          block.attachedCount++;
        }
        // The ghost scan's static candidate: the member draws over its box in the pose it just bound,
        // so the scan tests against that pose. A ground-pass member sorts under every entity and
        // cannot cover one; a member whose pose failed to bind skipped the restamp and the collect.
        // The collect runs only while the setting draws ghosts - off, the scan reads an empty list.
        if (collectOccluders && obj.groundPass !== true && po.occluder !== undefined) {
          po.occluder.depth = po.depth;
          po.occluder.tick = po.boundTick;
          po.occluder.restamp();
          this.occluders[this.occluderCount++] = po.occluder;
        }
      }
    }
    this.occluders.length = this.occluderCount;
    this.lastAnimTick = tick;
    this.lastMotionTime = motionTime;
    this.lastEnvironmentMotion = environmentMotion;
    this.lastWind = wind;
    this.lastTextureRevision = this.textures.retryRevision;
    this.lastFogEpoch = fogEpoch;
    this.lastCollectOccluders = collectOccluders;
    this.membersChanged = false;
  }

  /**
   * Keep the held box while `vp` stays inside it and it reaches no further than the slack past `vp`'s
   * sides, and exactly `vp`'s top and bottom; else hold `vp` so grown. A view that stood still a while
   * holds no slack, so a view at rest attaches what its cull box holds. Whether the box moved.
   */
  private hold(vp: Viewport): boolean {
    const held = this.held;
    const last = this.lastView;
    const still =
      vp.minX === last.minX && vp.maxX === last.maxX && vp.minY === last.minY && vp.maxY === last.maxY;
    last.minX = vp.minX;
    last.maxX = vp.maxX;
    last.minY = vp.minY;
    last.maxY = vp.maxY;
    this.stillUpdates = still ? this.stillUpdates + 1 : 0;
    const slack = this.stillUpdates >= HOLD_RELEASE_STILL_UPDATES ? 0 : this.holdSlack;
    if (
      vp.minX >= held.minX &&
      vp.maxX <= held.maxX &&
      held.maxX - held.minX <= vp.maxX - vp.minX + 2 * slack + HOLD_FIT_TOLERANCE &&
      vp.minY >= held.minY &&
      vp.maxY <= held.maxY &&
      held.maxY - held.minY <= vp.maxY - vp.minY + HOLD_FIT_TOLERANCE
    ) {
      return false;
    }
    held.minX = vp.minX - slack;
    held.maxX = vp.maxX + slack;
    held.minY = vp.minY;
    held.maxY = vp.maxY;
    return true;
  }

  /** Free the tall-object sprites (a map change re-invalidates them). */
  destroy(): void {
    for (const block of this.blocks.values()) {
      for (const po of block.objects) {
        po.sprite?.destroy();
        po.shadowSprite?.destroy();
        for (const overlay of po.overlaySprites) overlay.destroy();
      }
    }
    for (const sprite of this.spareBodies) sprite.destroy();
    for (const sprite of this.spareLitBodies) sprite.destroy();
    for (const sprite of this.spareSprites) sprite.destroy();
    this.litMembers.clear();
    this.spareBodies.length = 0;
    this.spareLitBodies.length = 0;
    this.spareSprites.length = 0;
    this.blocks.clear();
    this.blockByObject.clear();
    this.occluderCount = 0;
    this.occluders.length = 0;
    this.lastAnimTick = -1;
    this.lastMotionTime = -1;
    this.lastTextureRevision = -1;
    this.membersChanged = true;
  }
}
