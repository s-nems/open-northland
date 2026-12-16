import type { NodeBox } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type CensusKind,
  createObjectCounts,
  type LandscapeKind,
  type OwnedKindOf,
} from '@open-northland/editor/objects';
import { drawableFrame, type MapObjectSprite } from '@open-northland/render';
import { THUMB_BACKING_SCALE, thumbFit } from '@open-northland/world-view/art/building-thumb';
import { tintMultipliers } from '../../../layers/tints.js';
import type { ObjectsContent } from '../stage.js';

/** The square a sample's picture is drawn in, in design px. An editor design value. */
export const SAMPLE_PX = 64;
const SAMPLE_BACKING_PX = SAMPLE_PX * THUMB_BACKING_SCALE;
/** A pixel this transparent or more is no part of the object's colour. */
const SEEN_ALPHA = 128;
const CHANNEL_MAX = 255;
const RGBA = 4;

/** A kind of landscape object the map holds, at the highest level it takes. */
export interface MapKind {
  readonly name: string;
  readonly level: number;
}

/** What „Barwa” shows a kind's tints on: its picture, its mean colour, and whether a tint may brighten
 *  it, which only a flat object lying on the ground takes; a standing one is darkened or recoloured. */
export interface ObjectSampleArt {
  readonly pixels: ImageData;
  /** The picture as a URL, for a chip's background. */
  readonly picture: string;
  /** `0xRRGGBB`, the mean of the picture's seen pixels. */
  readonly colour: number;
  readonly brightens: boolean;
}

/** Where „Barwa” finds the kinds its swatches are shown on. */
export interface ObjectTintSamples {
  /** The kinds of the map's objects, the commonest first. */
  readonly kinds: () => readonly MapKind[];
  /** The map's objects changed in `box`: its kinds are counted again there. */
  readonly changed: (box: NodeBox) => void;
  /** A kind's picture and colour, null for one that draws nothing. */
  readonly art: (kind: MapKind) => Promise<ObjectSampleArt | null>;
  /** A kind's name as the catalogue gives it. */
  readonly label: (name: string) => string;
}

/** The landscape kinds of a census the content knows, the commonest first, each at its highest level. */
export function sampleKinds(
  census: readonly { readonly kind: CensusKind; readonly count: number }[],
  kinds: ReadonlyMap<string, LandscapeKind>,
): readonly MapKind[] {
  return census
    .flatMap(({ kind, count }) => {
      const known = kind.thing === 'landscape' ? kinds.get(kind.name) : undefined;
      return known === undefined ? [] : [{ name: known.name, level: known.highest, count }];
    })
    .sort((a, b) => b.count - a.count)
    .map(({ name, level }) => ({ name, level }));
}

/** The sample of `sprite`'s first frame, null when it has nothing to draw or shows no pixel. */
export function objectSampleArt(sprite: MapObjectSprite | null): ObjectSampleArt | null {
  const frame = sprite?.frames[0];
  const drawable = sprite === null || frame === undefined ? null : drawableFrame(sprite.source, frame);
  if (sprite === null || frame === undefined || drawable === null) return null;
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_BACKING_PX;
  canvas.height = SAMPLE_BACKING_PX;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return null;
  const fit = thumbFit(frame, SAMPLE_BACKING_PX, THUMB_BACKING_SCALE);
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
  const pixels = context.getImageData(0, 0, SAMPLE_BACKING_PX, SAMPLE_BACKING_PX);
  const colour = meanColour(pixels.data);
  if (colour === null) return null;
  return { pixels, picture: canvas.toDataURL(), colour, brightens: sprite.decor };
}

/** The mean `0xRRGGBB` of the pixels at least half seen, null for none. */
export function meanColour(data: Uint8ClampedArray): number | null {
  let red = 0;
  let green = 0;
  let blue = 0;
  let seen = 0;
  for (let at = 0; at < data.length; at += RGBA) {
    if ((data[at + 3] ?? 0) < SEEN_ALPHA) continue;
    red += data[at] ?? 0;
    green += data[at + 1] ?? 0;
    blue += data[at + 2] ?? 0;
    seen++;
  }
  if (seen === 0) return null;
  return (Math.round(red / seen) << 16) | (Math.round(green / seen) << 8) | Math.round(blue / seen);
}

/** `art`'s picture multiplied by the table's `colour` as the renderer multiplies the object, a standing
 *  one's channels never past their own. */
export function tintedPixels(art: ObjectSampleArt, colour: number): ImageData {
  const multipliers = tintMultipliers(colour, art.brightens);
  const source = art.pixels.data;
  const out = new ImageData(art.pixels.width, art.pixels.height);
  for (let at = 0; at < source.length; at += RGBA) {
    for (let channel = 0; channel < 3; channel++)
      out.data[at + channel] = Math.min(
        CHANNEL_MAX,
        (source[at + channel] ?? 0) * (multipliers[channel] ?? 1),
      );
    out.data[at + 3] = source[at + 3] ?? 0;
  }
  return out;
}

/** The samples of the kinds the map `scope` shows, counted by bands of node rows as „Znajdź na mapie”
 *  counts them, and named as the catalogue names them. */
export function tintSamples(
  scope: MapScopeModel,
  content: Pick<ObjectsContent, 'catalogue' | 'sprite'>,
  kinds: ReadonlyMap<string, LandscapeKind>,
  ownedKind: OwnedKindOf,
): ObjectTintSamples {
  const counts = createObjectCounts(scope, kinds, ownedKind);
  const labels = new Map(
    content.catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.label] as const] : [],
    ),
  );
  return {
    kinds: () => sampleKinds(counts.census().kinds, kinds),
    changed: (box) => counts.changed(box),
    art: async (kind) => objectSampleArt(await content.sprite(kind.name, kind.level)),
    label: (name) => labels.get(name) ?? name,
  };
}
