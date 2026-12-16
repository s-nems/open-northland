import type { RgbaImage } from '@open-northland/formats/image';
import { diag } from '@open-northland/platform/log';
import { type CellBox, mapPreviewSize } from '@open-northland/render';
import {
  createInlineMinimapBaker,
  createWorkerMinimapBaker,
  type MinimapBakeScene,
  type MinimapPatchBaker,
  pictureBands,
  RGBA,
} from '@open-northland/world-view/minimap/bake';

/** The map's terrain as the game's lists show a map without a picture of its own. */
export interface PreviewBake {
  /** The terrain as it stands, a buffer the caller owns; null once disposed. */
  picture(): Promise<RgbaImage | null>;
  /** Bakes the whole picture ahead, so the first picture a save asks for bakes only what changed. */
  warm(): void;
  /** As the minimap's baker takes a patch. */
  patch(box: CellBox, part: MinimapBakeScene): void;
  dispose(): void;
}

/**
 * The terrain at the size the pipeline gives a shipped map's preview, baked as the minimap is, by a
 * baker of its own: one baker keeps the picture of one size, so sharing the minimap's would bake both
 * pictures whole each time. The baker is made at the first picture or warm-up asked for, from `scene`
 * as the terrain then stands, and follows the patches after; a worker that fails is replaced by a
 * baker on this thread. Measured on a 150 x 200 map (563 x 420 px, dev server, M2 Pro): the whole
 * bake with the worker's start takes 0.5 to 0.9 s, which the warm-up moves off the first save; a bake
 * after a stroke of 30 x 30 cells takes 13 to 37 ms.
 */
export function createPreviewBake(width: number, height: number, scene: () => MinimapBakeScene): PreviewBake {
  const { width: pxW, height: pxH } = mapPreviewSize(width, height);
  let baker: MinimapPatchBaker | null = null;
  let inline = false;
  let disposed = false;
  /** The last whole picture, which a bake's rows are written over. */
  let whole: Uint8Array | null = null;
  const bake = async (): Promise<Uint8Array> => {
    baker ??= createWorkerMinimapBaker(scene());
    const answer = await baker.bake(pxW, pxH, 'natural');
    if (answer.rows === undefined) whole = answer.rgba;
    else if (whole === null) throw new Error('map preview: rows came before the whole picture');
    else {
      for (const band of pictureBands({ rgba: answer.rgba, rows: answer.rows }, pxW))
        whole.set(band.rgba, band.start * pxW * RGBA);
    }
    return whole;
  };
  return {
    async picture() {
      if (disposed) return null;
      let rgba: Uint8Array;
      try {
        rgba = await bake();
      } catch (error) {
        // A disposed baker ends the bakes it holds: nothing waits for the picture any more.
        if (disposed) return null;
        if (inline) throw error;
        diag.warn('hud', `map preview bake failed: ${String(error)}`);
        baker?.dispose();
        baker = createInlineMinimapBaker(scene());
        inline = true;
        whole = null;
        rgba = await bake();
      }
      return { width: pxW, height: pxH, rgba: rgba.slice() };
    },
    warm() {
      // A failed warm-up leaves the next picture to bake on this thread.
      if (!disposed && baker === null) bake().catch(() => undefined);
    },
    patch(box, part) {
      baker?.patch(box, part);
    },
    dispose() {
      disposed = true;
      baker?.dispose();
    },
  };
}
