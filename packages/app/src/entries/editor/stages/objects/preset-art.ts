import type {
  LandscapeKind,
  LandscapePart,
  LandscapePreset,
  ScatterPreset,
} from '@open-northland/editor/objects';
import { drawableFrame, type MapObjectSprite } from '@open-northland/render';
import { THUMB_BACKING_SCALE } from '../../../../hud/dom/building-thumb.js';
import { goodIconMarkup } from '../../../../hud/dom/good-art.js';
import { createStaticPictures, showPicture } from '../../../../hud/dom/static-picture.js';
import { THUMB_PX } from './thumbs.js';

/** Where a landscape preset's picture stands its graphics, in world px from the picture's middle node,
 *  back to front: a small group, two behind and one before. Editor design values. */
const GROUP_PLACES = [
  { x: -18, y: -8 },
  { x: 18, y: -6 },
  { x: 0, y: 8 },
] as const;

export interface PresetArtDeps {
  readonly sprite: (name: string, level: number) => Promise<MapObjectSprite | null>;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  /** Paint the game's picture of `species` into `image`, `boxPx` square; false where it has none. */
  readonly animal: (image: HTMLImageElement, species: string, boxPx: number) => boolean;
  /** Fill a good icon's frame with the swarm fish, `boxPx` square. */
  readonly fish: (frame: HTMLElement, boxPx: number) => void;
}

/**
 * The pictures of the presets, made from the game's own art each time the editor runs, as the repository
 * holds none of it: a landscape preset's leading graphics as a small group, full grown; a preset of
 * animals as its leading species; the fishing ground as the swarm fish.
 */
export function createPresetArt(
  deps: PresetArtDeps,
): (preset: ScatterPreset, image: HTMLImageElement) => Promise<boolean> {
  const pictures = createStaticPictures();
  return async (preset, image) => {
    if (preset.sows === 'herds') {
      const species = preset.parts[0]?.species;
      return species !== undefined && deps.animal(image, species, THUMB_PX);
    }
    if (preset.sows === 'shoals') {
      const holder = document.createElement('span');
      holder.innerHTML = goodIconMarkup(THUMB_PX);
      const frame = holder.firstElementChild;
      if (!(frame instanceof HTMLElement)) return false;
      image.replaceWith(frame);
      const inner = frame.querySelector('i');
      if (inner instanceof HTMLElement) deps.fish(inner, THUMB_PX);
      return true;
    }
    const names = groupOf(preset, deps.kinds);
    const sprites = await Promise.all(names.map((kind) => deps.sprite(kind.name, kind.highest)));
    const size = THUMB_PX * THUMB_BACKING_SCALE;
    const picture = pictures.picture(preset.id, size, size, (context) => drawGroup(context, sprites, size));
    if (picture === null || sprites.every((sprite) => sprite === null)) return false;
    showPicture(image, picture);
    return true;
  };
}

/** The graphics a landscape preset's picture shows, back to front: its parts' first graphics by weight
 *  with the leading part's in front, and the leading part again where it has fewer parts than places. */
function groupOf(preset: LandscapePreset, kinds: ReadonlyMap<string, LandscapeKind>): LandscapeKind[] {
  const graphicsOf = (part: LandscapePart): LandscapeKind[] =>
    (Object.values(part.kinds)[0] ?? []).flatMap((name) => kinds.get(name) ?? []);
  const byWeight = [...preset.parts].sort((a, b) => b.weight - a.weight);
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
