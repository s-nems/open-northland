import { describe, expect, it } from 'vitest';
import {
  ICE_BLOCK_VARIANTS,
  ICE_FRAME_H,
  ICE_FRAME_W,
  ICE_SHARDS,
  ICE_SHATTER_TICKS,
  type IceBlockPose,
  type IceShardPose,
  iceBlockAtlas,
  poseIceBlock,
  poseIceShard,
} from '../../../src/data/effects/ice-block.js';

const RGBA = 4;
const ALPHA = 3;
const FREEZE_TICKS = 360;
const BLOCK = { width: 30, height: 50 };
const SEEDS = 200;

describe('ice block', () => {
  it('cuts blocks that leave their corners clear and let the body show through their middle', () => {
    const atlas = iceBlockAtlas();
    const stride = ICE_FRAME_W * ICE_BLOCK_VARIANTS;
    for (let variant = 0; variant < ICE_BLOCK_VARIANTS; variant++) {
      const alphaAt = (x: number, y: number): number =>
        atlas[(y * stride + variant * ICE_FRAME_W + x) * RGBA + ALPHA] ?? 0;
      expect(alphaAt(0, 0)).toBe(0);
      expect(alphaAt(ICE_FRAME_W - 1, 0)).toBe(0);
      const middle = alphaAt(ICE_FRAME_W / 2, ICE_FRAME_H / 2);
      expect(middle).toBeGreaterThan(0);
      expect(middle).toBeLessThan(160);
    }
  });

  it('closes over the body, stands whole, and is gone by the thaw', () => {
    const pose: IceBlockPose = { scaleX: 0, scaleY: 0, alpha: 0 };
    poseIceBlock(pose, 0, FREEZE_TICKS);
    expect(pose.alpha).toBe(0);
    poseIceBlock(pose, FREEZE_TICKS / 2, FREEZE_TICKS);
    expect(pose).toEqual({ scaleX: 1, scaleY: 1, alpha: 1 });
    poseIceBlock(pose, FREEZE_TICKS, FREEZE_TICKS);
    expect(pose.alpha).toBe(0);
  });

  it('throws every shard out of the block and lays it on the ground before it fades', () => {
    const pose: IceShardPose = { x: 0, y: 0, rotation: 0, scale: 0, alpha: 0 };
    for (let seed = 0; seed < SEEDS; seed++) {
      for (let shard = 0; shard < ICE_SHARDS; shard++) {
        poseIceShard(pose, shard, 0, seed, BLOCK.width, BLOCK.height);
        expect(Math.abs(pose.x)).toBeLessThanOrEqual(BLOCK.width / 2);
        expect(pose.y).toBeLessThan(0);
        expect(pose.y).toBeGreaterThanOrEqual(-BLOCK.height);
        expect(pose.alpha).toBe(1);
        poseIceShard(pose, shard, ICE_SHATTER_TICKS, seed, BLOCK.width, BLOCK.height);
        const landed = pose.y;
        expect(pose.alpha).toBe(0);
        poseIceShard(pose, shard, ICE_SHATTER_TICKS - 1, seed, BLOCK.width, BLOCK.height);
        expect(pose.y).toBe(landed);
      }
    }
  });
});
