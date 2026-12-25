import type { SCALE_MODE, TextureSource } from 'pixi.js';

/** Switches the filter of a page that may already be on the GPU. Pixi sets a texture's filter at its
 *  upload and on the style's change event, which assigning `scaleMode` alone does not send. */
export function setPageSampling(source: TextureSource, mode: SCALE_MODE): void {
  if (source.scaleMode === mode) return;
  source.scaleMode = mode;
  source.style.update();
}
