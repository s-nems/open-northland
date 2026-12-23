import { TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createPooled, meshablePooled } from '../../../src/gpu/sprite-pool/pooled-entity.js';

/** Which pooled entities the sprite layer draws from its retained mesh. */

const palette = { source: new TextureSource({ width: 256, height: 4 }), colours: 4 };
function attached(...args: Parameters<typeof createPooled>): ReturnType<typeof createPooled> {
  const pe = createPooled(...args);
  pe.attached = true;
  return pe;
}

describe('the mesh offer', () => {
  it('takes every attached entity but a vehicle drawing paletted meshes', () => {
    expect(meshablePooled(attached('settler', palette))).toBe(true);
    expect(meshablePooled(attached('settler', undefined))).toBe(true);
    expect(meshablePooled(attached('vehicle', undefined))).toBe(true);
    expect(meshablePooled(attached('building', undefined))).toBe(true);
    expect(meshablePooled(attached('vehicle', palette))).toBe(false);
    expect(meshablePooled(createPooled('settler', undefined))).toBe(false);
  });
});
