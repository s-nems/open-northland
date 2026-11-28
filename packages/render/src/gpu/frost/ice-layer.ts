import { entityById, type SimEvent, type WorldSnapshot } from '@open-northland/sim';
import { BufferImageSource, type Container, Rectangle, Sprite, Texture } from 'pixi.js';
import {
  ICE_BLOCK_VARIANTS,
  ICE_CHUNKS,
  ICE_DUST_FRAME,
  ICE_FRAME_H,
  ICE_FRAME_W,
  ICE_SHARD_FRAME_PX,
  ICE_SHARD_FRAMES,
  ICE_SHARDS,
  ICE_SHATTER_TICKS,
  type IceBlockPose,
  type IceDustPose,
  type IceShardPose,
  iceBlockAtlas,
  iceShardFrame,
  iceShardStrip,
  poseIceBlock,
  poseIceDust,
  poseIceShard,
  sizeIceBlock,
} from '../../data/effects/ice-block.js';
import { frac } from '../../data/effects/random.js';
import { isVisible, type Viewport } from '../../data/projection/index.js';
import { SHADOW_DEPTH_EPS } from '../../data/scene/index.js';
import {
  readAtomicDuration,
  readAtomicElapsed,
  readFrozenPose,
} from '../../data/scene/snapshot-readers/index.js';
import { retireUndrawn } from '../overlays/retained-pool.js';
import { WalkerHits } from '../overlays/walker-hits.js';
import type { DrawnGeometry, DrawnWalker } from '../sprite-pool/index.js';
import { worldBatched } from '../world-batch/batcher.js';

/** A body whose drawn bounds are not known this frame, world px. */
const FALLBACK_BODY_WIDTH = 20;
const FALLBACK_BODY_HEIGHT = 34;
/** How far under its anchor a body's drawn bounds may put the block's base, and the ice under them. */
const MAX_TOE_REACH = 8;
const BASE_MARGIN = 2;
/** The block's far half, drawn under the body: darker, and nearly solid. */
const BACK_TINT = 0x5f93c4;
const BACK_ALPHA = 0.8;
/** The seeds a breaking block draws its pieces' paths from. */
const SEED_SPAN = 2 ** 32;

export interface IceFrame {
  readonly snapshot: WorldSnapshot;
  /** The drawn humans on the map ground, off the pool's culled draw list. */
  readonly walkers: readonly DrawnWalker[];
  readonly drawn: DrawnGeometry;
  readonly viewport: Viewport;
  /** Interpolated render clock, `tick + alpha`. */
  readonly renderTime: number;
}

/** A freeze's first tick and its length. */
interface Freeze {
  readonly start: number;
  readonly duration: number;
}

interface Block {
  readonly back: Sprite;
  readonly front: Sprite;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

interface Shatter {
  readonly dust: Sprite;
  readonly shards: readonly Sprite[];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly birth: number;
}

/**
 * The ice round each drawn body frozen solid, and the shards of a block whose body was killed in it
 * (`data/effects/ice-block.ts`). A block is two sprites of one frame in the depth-sorted sprite layer,
 * one under the body and one over it; a broken block's pieces and dust are frames of the piece strip.
 */
export class IceLayer {
  private source: BufferImageSource | undefined;
  private textures: Texture[] | undefined;
  private shardSource: BufferImageSource | undefined;
  private shardTextures: Texture[] | undefined;
  private readonly blocks = new Map<number, Block>();
  private readonly seen = new Set<number>();
  private readonly shatters: Shatter[] = [];
  private readonly blockPose: IceBlockPose = { scaleX: 1, scaleY: 1, alpha: 1 };
  private readonly shardPose: IceShardPose = { x: 0, y: 0, rotation: 0, scale: 1, alpha: 1 };
  private readonly dustPose: IceDustPose = { scale: 1, alpha: 1 };
  private readonly frozen = new WalkerHits<Freeze>((snapshot, ref) => {
    const components = entityById(snapshot, ref)?.components;
    if (components === undefined || readFrozenPose(components) === null) return undefined;
    const elapsed = readAtomicElapsed(components, snapshot.tick) ?? 0;
    return { start: snapshot.tick - elapsed, duration: readAtomicDuration(components) ?? 0 };
  });

  constructor(private readonly spriteLayer: Container) {}

  /** Break the drawn block of each body that died frozen this tick. */
  ingest(events: readonly SimEvent[], tick: number): void {
    for (const event of events) {
      if (event.kind !== 'settlerDied' || event.frozen !== true) continue;
      const block = this.blocks.get(event.entity);
      if (block !== undefined) this.shatter(block, event.entity, tick);
    }
  }

  draw(frame: IceFrame): void {
    this.seen.clear();
    for (const { ref, value } of this.frozen.of(frame.snapshot, frame.walkers)) {
      const feet = frame.drawn.anchorOf(ref);
      const depth = frame.drawn.depthOf?.(ref);
      if (feet === undefined || depth === undefined) continue;
      if (!isVisible(frame.viewport, feet.x, feet.y)) continue;
      const block = this.blockOf(ref);
      const bounds = frame.drawn.boundsOf(ref);
      // The anchor is the middle of the feet, whose toes reach a little below it.
      const base = Math.min(bounds?.maxY ?? feet.y, feet.y + MAX_TOE_REACH) + BASE_MARGIN;
      sizeIceBlock(
        block,
        bounds === undefined ? FALLBACK_BODY_WIDTH : bounds.maxX - bounds.minX,
        bounds === undefined ? FALLBACK_BODY_HEIGHT : base - bounds.minY,
      );
      block.x = feet.x;
      block.y = base;
      block.depth = depth;
      this.placeBlock(block, ref, frame.renderTime - value.start, value.duration);
      this.seen.add(ref);
    }
    retireUndrawn(this.blocks, this.seen, destroyBlock);
    this.drawShatters(frame.renderTime);
  }

  destroy(): void {
    for (const block of this.blocks.values()) destroyBlock(block);
    this.blocks.clear();
    for (const shatter of this.shatters) destroyShards(shatter);
    this.shatters.length = 0;
    for (const texture of this.shardTextures ?? []) texture.destroy();
    this.shardTextures = undefined;
    this.shardSource?.destroy();
    this.shardSource = undefined;
    for (const texture of this.textures ?? []) texture.destroy();
    this.textures = undefined;
    this.source?.destroy();
    this.source = undefined;
  }

  private blockOf(ref: number): Block {
    let block = this.blocks.get(ref);
    if (block !== undefined) return block;
    const texture = this.blockTextures()[ref % ICE_BLOCK_VARIANTS] ?? Texture.EMPTY;
    const back = this.sprite(texture);
    back.tint = BACK_TINT;
    const front = this.sprite(texture);
    for (const half of [back, front]) half.anchor.set(0.5, 1);
    block = { back, front, x: 0, y: 0, width: 0, height: 0, depth: 0 };
    this.blocks.set(ref, block);
    return block;
  }

  private sprite(texture: Texture): Sprite {
    const sprite = worldBatched(new Sprite(texture));
    this.spriteLayer.addChild(sprite);
    return sprite;
  }

  private placeBlock(block: Block, ref: number, age: number, duration: number): void {
    const pose = this.blockPose;
    poseIceBlock(pose, age, duration);
    // Blocks are mirrored independently of their variant, so a frozen rank is not one crystal repeated.
    const mirror = Math.floor(ref / ICE_BLOCK_VARIANTS) % 2 === 0 ? 1 : -1;
    const scaleX = (mirror * pose.scaleX * block.width) / ICE_FRAME_W;
    const scaleY = (pose.scaleY * block.height) / ICE_FRAME_H;
    block.back.position.set(block.x, block.y);
    block.back.scale.set(scaleX, scaleY);
    block.front.position.set(block.x, block.y);
    block.front.scale.set(scaleX, scaleY);
    block.back.alpha = pose.alpha * BACK_ALPHA;
    block.front.alpha = pose.alpha;
    block.back.zIndex = block.depth - SHADOW_DEPTH_EPS;
    block.front.zIndex = block.depth + SHADOW_DEPTH_EPS;
  }

  private shatter(block: Block, ref: number, tick: number): void {
    const textures = this.splinterTextures();
    const seed = Math.floor(frac(ref, tick) * SEED_SPAN);
    const shards = Array.from({ length: ICE_SHARDS }, (_, i) => {
      const shard = this.sprite(textures[iceShardFrame(i, seed)] ?? Texture.EMPTY);
      shard.anchor.set(0.5);
      // The bulk lies under the splinters thrown over it.
      shard.zIndex = block.depth + SHADOW_DEPTH_EPS * (i < ICE_CHUNKS ? 1 : 2);
      return shard;
    });
    const dust = this.sprite(textures[ICE_DUST_FRAME] ?? Texture.EMPTY);
    dust.anchor.set(0.5);
    dust.position.set(block.x, block.y - block.height / 2);
    dust.zIndex = block.depth + SHADOW_DEPTH_EPS * 3;
    this.shatters.push({
      dust,
      shards,
      x: block.x,
      y: block.y,
      width: block.width,
      height: block.height,
      seed,
      birth: tick,
    });
  }

  private drawShatters(renderTime: number): void {
    const pose = this.shardPose;
    let kept = 0;
    for (const shatter of this.shatters) {
      const age = renderTime - shatter.birth;
      if (age >= ICE_SHATTER_TICKS) {
        destroyShards(shatter);
        continue;
      }
      this.shatters[kept++] = shatter;
      poseIceDust(this.dustPose, Math.max(0, age));
      shatter.dust.scale.set(
        (this.dustPose.scale * shatter.width) / ICE_SHARD_FRAME_PX,
        (this.dustPose.scale * shatter.height) / ICE_SHARD_FRAME_PX,
      );
      shatter.dust.alpha = this.dustPose.alpha;
      for (let i = 0; i < shatter.shards.length; i++) {
        const shard = shatter.shards[i];
        if (shard === undefined) continue;
        poseIceShard(pose, i, Math.max(0, age), shatter.seed, shatter.width, shatter.height);
        shard.position.set(shatter.x + pose.x, shatter.y + pose.y);
        shard.rotation = pose.rotation;
        shard.scale.set(pose.scale);
        shard.alpha = pose.alpha;
      }
    }
    this.shatters.length = kept;
  }

  private blockTextures(): readonly Texture[] {
    if (this.textures !== undefined) return this.textures;
    const source = new BufferImageSource({
      resource: iceBlockAtlas(),
      width: ICE_FRAME_W * ICE_BLOCK_VARIANTS,
      height: ICE_FRAME_H,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
    });
    this.source = source;
    this.textures = stripTextures(source, ICE_BLOCK_VARIANTS, ICE_FRAME_W, ICE_FRAME_H);
    return this.textures;
  }

  private splinterTextures(): readonly Texture[] {
    if (this.shardTextures !== undefined) return this.shardTextures;
    const source = new BufferImageSource({
      resource: iceShardStrip(),
      width: ICE_SHARD_FRAME_PX * (ICE_SHARD_FRAMES + 1),
      height: ICE_SHARD_FRAME_PX,
      alphaMode: 'premultiplied-alpha',
      scaleMode: 'linear',
    });
    this.shardSource = source;
    this.shardTextures = stripTextures(source, ICE_SHARD_FRAMES + 1, ICE_SHARD_FRAME_PX, ICE_SHARD_FRAME_PX);
    return this.shardTextures;
  }
}

function destroyBlock(block: Block): void {
  block.back.destroy();
  block.front.destroy();
}

function destroyShards(shatter: Shatter): void {
  shatter.dust.destroy();
  for (const shard of shatter.shards) shard.destroy();
}

/** The `count` frames, each `width` by `height`, laid side by side in `source`. */
function stripTextures(source: BufferImageSource, count: number, width: number, height: number): Texture[] {
  return Array.from(
    { length: count },
    (_, i) => new Texture({ source, frame: new Rectangle(i * width, 0, width, height) }),
  );
}
