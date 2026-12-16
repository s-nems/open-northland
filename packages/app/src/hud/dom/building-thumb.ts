import { type BuildingBobRef, drawableFrame, lookupFrame, type SpriteSheet } from '@open-northland/render';
import { createStaticPictures, showPicture } from '@open-northland/ui/static-picture';

/**
 * A building's picture for a card: its look's finished body cut from the sheet's already-loaded building
 * pages, the same frame the map draws, so construction shows the actual game building. Drawn once per look
 * and size into a static picture (static-picture.ts), so it needs no second fetch.
 */

/** Backing pixels per design px, so the thumb stays crisp on a scaled plane. */
export const THUMB_BACKING_SCALE = 2;

export interface ThumbFit {
  /** The source rect to take from the frame. */
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
  /** Where it lands in the `box` square. */
  readonly dx: number;
  readonly dy: number;
  readonly dw: number;
  readonly dh: number;
}

/** Contain the whole frame in a `box` square, centred: a tall body (a tower) stands small and whole
 *  rather than cropped. */
export function thumbFit(
  frame: { readonly width: number; readonly height: number },
  box: number,
  maxScale = Number.POSITIVE_INFINITY,
): ThumbFit {
  const { width, height } = frame;
  const scale = Math.min(box / width, box / height, maxScale);
  const dw = width * scale;
  const dh = height * scale;
  return { sx: 0, sy: 0, sw: width, sh: height, dx: (box - dw) / 2, dy: (box - dh) / 2, dw, dh };
}

export interface BuildingThumbs {
  /** Show `look`'s finished body in `image` at `boxPx` design px; false leaves the image empty (no sheet,
   *  no art of the look loaded, or a GPU-only page) and the card shows its glyph instead. */
  paint(image: HTMLImageElement, look: number, boxPx: number): boolean;
  /** Whether the sheet holds the art of `look`. */
  holds(look: number): boolean;
  /** The look a card of `typeId` pictures for `tribe`: the one its seat would raise. */
  lookOf(typeId: number, tribe: number): number | undefined;
}

/** The first skin of `look`'s last stage, where the sheet holds its art. */
function finishedBody(sheet: SpriteSheet | undefined, look: number): BuildingBobRef | undefined {
  const binding = sheet?.bindings.building;
  return typeof binding === 'object' ? binding.byLook[look]?.stages.at(-1)?.bodies[0] : undefined;
}

export function createBuildingThumbs(
  sheet: SpriteSheet | undefined,
  lookOf: BuildingThumbs['lookOf'],
): BuildingThumbs {
  const pictures = createStaticPictures();
  return {
    lookOf,
    holds: (look) => finishedBody(sheet, look) !== undefined,
    paint: (image, look, boxPx) => {
      const ref = finishedBody(sheet, look);
      if (sheet === undefined || ref === undefined) return false;
      const draw = typeof ref === 'number' ? { bob: ref, layer: undefined } : ref;
      const layer = draw.layer !== undefined ? sheet.families?.[draw.layer] : sheet.kindLayers?.building;
      const frame = layer === undefined ? null : lookupFrame(layer.atlas, draw.bob);
      const drawable = frame === null || layer === undefined ? null : drawableFrame(layer.source, frame);
      if (frame === null || drawable === null) return false;
      const size = boxPx * THUMB_BACKING_SCALE;
      const picture = pictures.picture(`${look}:${size}`, size, size, (ctx) => {
        const fit = thumbFit(frame, size);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          drawable.image,
          drawable.x + fit.sx,
          drawable.y + fit.sy,
          fit.sw,
          fit.sh,
          fit.dx,
          fit.dy,
          fit.dw,
          fit.dh,
        );
      });
      if (picture === null) return false;
      showPicture(image, picture);
      return true;
    },
  };
}
