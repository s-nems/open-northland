import type { BlockOverlay } from '../../src/nav/block-overlay.js';
import type { NodeId } from '../../src/nav/terrain/index.js';

/** Membership across several overlays. `size` may count a node two layers share twice. */
export class LayeredBlocks implements BlockOverlay {
  private readonly layers: readonly BlockOverlay[];
  constructor(layers: readonly BlockOverlay[]) {
    this.layers = layers;
  }
  has(node: NodeId): boolean {
    for (const layer of this.layers) {
      if (layer.has(node)) return true;
    }
    return false;
  }
  get size(): number {
    let total = 0;
    for (const layer of this.layers) total += layer.size;
    return total;
  }
}
