import {
  type Assortment,
  assortmentKey,
  type LandscapeKind,
  type LandscapePart,
  type LandscapeSowing,
} from '@open-northland/editor/objects';
import { drawableFrame, type MapObjectSprite } from '@open-northland/render';
import { createStaticPictures, showPicture } from '@open-northland/ui/static-picture';
import { THUMB_BACKING_SCALE } from '@open-northland/world-view/art/building-thumb';
import { paintShoal, THUMB_PX } from './thumbs.js';

/** Where a landscape set's picture stands its graphics, in world px from the picture's middle node,
 *  back to front: a small group, two behind and one before. Editor design values. */
const GROUP_PLACES = [
  { x: -18, y: -8 },
  { x: 18, y: -6 },
  { x: 0, y: 8 },
] as const;

export interface AssortmentArtDeps {
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** Paint the game's picture of `species` into `image`, `boxPx` square; false where it has none. */
  readonly animal: (image: HTMLImageElement, species: string, boxPx: number) => boolean;
  /** Fill a good icon's frame with the swarm fish, `boxPx` square. */
  readonly fish: (frame: HTMLElement, boxPx: number) => void;
}

/**
 * The pictures of the sets, made from the game's own art each time the editor runs, as the repository
 * holds none of it, once a set while the editor runs: a landscape set's leading graphics as a small group;
 * a set of animals as its leading species; the fishing ground as the swarm fish.
 */
export function createAssortmentArt(
  deps: AssortmentArtDeps,
): (assortment: Assortment, image: HTMLImageElement) => Promise<boolean> {
  const pictures = createStaticPictures();
  return async (assortment, image) => {
    const { sowing } = assortment;
    if (sowing.sows === 'herds') {
      const species = [...sowing.parts].sort((a, b) => b.weight - a.weight)[0]?.species;
      return species !== undefined && deps.animal(image, species, THUMB_PX);
    }
    if (sowing.sows === 'shoals') return paintShoal(image, deps.fish);
    const shown = groupOf(sowing, deps.kinds);
    const sprites = await Promise.all(shown.map(({ kind, level }) => deps.sprite(kind.name, level)));
    const size = THUMB_PX * THUMB_BACKING_SCALE;
    const key = assortmentKey(assortment);
    const picture = pictures.picture(key, size, size, (context) => drawGroup(context, sprites, size));
    if (picture === null || sprites.every((sprite) => sprite === null)) return false;
    showPicture(image, picture);
    return true;
  };
}

/** A graphic a set's picture shows, at its level. */
interface Shown {
  readonly kind: LandscapeKind;
  readonly level: number;
}

/** The graphics a landscape set's picture shows, back to front: its parts' leading graphics by weight
 *  with the leading part's in front, and the leading part again where it has fewer parts than places. A
 *  part's graphics lead by their draws, at the level drawn; one that weighs none by its first ground's
 *  order, full grown. */
function groupOf(sowing: LandscapeSowing, kinds: ReadonlyMap<string, LandscapeKind>): Shown[] {
  const graphicsOf = (part: LandscapePart): Shown[] =>
    part.draws === undefined
      ? (Object.values(part.kinds)[0] ?? []).flatMap((name) => {
          const kind = kinds.get(name);
          return kind === undefined ? [] : [{ kind, level: kind.highest }];
        })
      : [...part.draws]
          .sort((a, b) => b.weight - a.weight)
          .flatMap(({ name, level }) => {
            const kind = kinds.get(name);
            return kind === undefined ? [] : [{ kind, level }];
          });
  const byWeight = [...sowing.parts].sort((a, b) => b.weight - a.weight);
  const chosen = byWeight.flatMap((part) => graphicsOf(part).slice(0, 1)).slice(0, GROUP_PLACES.length);
  const leading = byWeight[0] === undefined ? [] : graphicsOf(byWeight[0]);
  for (let at = 1; chosen.length < GROUP_PLACES.length; at++) {
    const next = leading[at % leading.length];
    if (next === undefined) break;
    chosen.push(next);
  }
  // The leading kind stands in front, where the picture shows it whole.
  return [...chosen.slice(1), ...chosen.slice(0, 1)];
}

/** Draws `sprites` on their places, the group fitted into the square and kept to the game's scale. */
function drawGroup(
  context: CanvasRenderingContext2D,
  sprites: readonly (MapObjectSprite | null)[],
  size: number,
): void {
  const placed = sprites.flatMap((sprite, at) => {
    const frame = sprite?.frames[0];
    const place = GROUP_PLACES[at];
    const drawable = sprite === null || frame === undefined ? null : drawableFrame(sprite.source, frame);
    if (frame === undefined || drawable === null || place === undefined) return [];
    return [{ drawable, frame, left: place.x + frame.offsetX, top: place.y + frame.offsetY }];
  });
  if (placed.length === 0) return;
  const left = Math.min(...placed.map((p) => p.left));
  const top = Math.min(...placed.map((p) => p.top));
  const width = Math.max(...placed.map((p) => p.left + p.frame.width)) - left;
  const height = Math.max(...placed.map((p) => p.top + p.frame.height)) - top;
  const scale = Math.min(size / width, size / height, THUMB_BACKING_SCALE);
  const dx = (size - width * scale) / 2;
  const dy = size - height * scale;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  for (const { drawable, frame, left: x, top: y } of placed)
    context.drawImage(
      drawable.image,
      drawable.x,
      drawable.y,
      frame.width,
      frame.height,
      dx + (x - left) * scale,
      dy + (y - top) * scale,
      frame.width * scale,
      frame.height * scale,
    );
}
