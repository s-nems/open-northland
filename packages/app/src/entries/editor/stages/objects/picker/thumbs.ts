import { drawableFrame, type MapObjectSprite } from '@open-northland/render';
import { THUMB_BACKING_SCALE, thumbFit } from '../../../../../hud/dom/building-thumb.js';
import { goodIconMarkup } from '../../../../../hud/dom/good-art.js';
import { createStaticPictures, showPicture } from '../../../../../hud/dom/static-picture.js';

/** A thumbnail's square in design px. An editor design value. */
export const THUMB_PX = 44;
/** A frame this narrow or this low reads as nothing in a thumbnail. An editor design value. */
const BLANK_FRAME_PX = 3;

/** The kinds' pictures for the catalogue's tiles, each drawn once from the map loader's sprite. */
export interface ObjectThumbs {
  /** Show `sprite`'s first frame in `image` under `key`; false when there is nothing to draw or the
   *  frame is too small to read. */
  paint(image: HTMLImageElement, key: string, sprite: MapObjectSprite | null): boolean;
}

/** Puts in place of `image` a good icon's frame that `fish` fills with the swarm fish. */
export function paintShoal(
  image: HTMLImageElement,
  fish: (frame: HTMLElement, boxPx: number) => void,
): boolean {
  const holder = document.createElement('span');
  holder.innerHTML = goodIconMarkup(THUMB_PX);
  const frame = holder.firstElementChild;
  if (!(frame instanceof HTMLElement)) return false;
  image.replaceWith(frame);
  const inner = frame.querySelector('i');
  if (inner instanceof HTMLElement) fish(inner, THUMB_PX);
  return true;
}

export function createObjectThumbs(): ObjectThumbs {
  const pictures = createStaticPictures();
  const size = THUMB_PX * THUMB_BACKING_SCALE;
  return {
    paint(image, key, sprite) {
      const frame = sprite?.frames[0];
      const drawable = sprite === null || frame === undefined ? null : drawableFrame(sprite.source, frame);
      if (frame === undefined || drawable === null) return false;
      if (frame.width <= BLANK_FRAME_PX || frame.height <= BLANK_FRAME_PX) return false;
      const picture = pictures.picture(key, size, size, (context) => {
        const fit = thumbFit(frame, size, THUMB_BACKING_SCALE);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.drawImage(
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
