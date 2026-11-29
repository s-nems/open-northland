import type { VehicleGraphics } from '@open-northland/data';
import type { AtlasManifest } from '@open-northland/render';
import { GUIDEPOST_ATLAS_BAKED, GUIDEPOST_POST_BOB } from '../../../content/guidepost-gfx.js';
import type { ContentIr } from '../../../content/ir/rows.js';
import {
  animalPictureBob,
  servedAtlas,
  standingVehicleFrame,
  vehiclePictureRows,
} from '../../../content/sprite-good-icons.js';
import { humanPaletteBook } from '../../../content/sprite-sheet/human-palettes.js';
import { diag } from '../../../diag/index.js';
import { knowledgeFilm } from '../../knowledge/film.js';
import { buildingPicture, type PictureLayer } from '../../knowledge/picture.js';
import { type BuildingThumbs, THUMB_BACKING_SCALE, thumbFit } from '../building-thumb.js';
import type { GoodIconPainter } from '../good-art.js';
import { createStaticPictures, type StaticPicture, showPicture } from '../static-picture.js';
import type { KnowledgeArt } from './context.js';
import { ColouredPages, createKnowledgeMotion, filmStill } from './motion.js';

interface PlacedFrame<Layer extends PictureLayer> {
  readonly layer: Layer;
  readonly rect: AtlasManifest['frames'][number]['rect'];
  readonly left: number;
  readonly top: number;
}

/** The frames of `layers` and their box from one anchor; null when the first, the body, draws nothing. */
export function placeLayers<Layer extends PictureLayer>(
  layers: readonly Layer[],
  framesOf: (layer: Layer) => AtlasManifest['frames'][number] | undefined,
): {
  readonly frames: readonly PlacedFrame<Layer>[];
  readonly width: number;
  readonly height: number;
} | null {
  const frames: PlacedFrame<Layer>[] = [];
  for (const layer of layers) {
    const frame = framesOf(layer);
    if (frame === undefined || frame.rect.width === 0) continue;
    frames.push({
      layer,
      rect: frame.rect,
      left: frame.offsetX + layer.x,
      top: frame.offsetY + layer.y,
    });
  }
  if (frames[0]?.layer !== layers[0]) return null;
  const left = Math.min(...frames.map((f) => f.left));
  const top = Math.min(...frames.map((f) => f.top));
  const width = Math.max(...frames.map((f) => f.left + f.rect.width)) - left;
  const height = Math.max(...frames.map((f) => f.top + f.rect.height)) - top;
  return {
    frames: frames.map((f) => ({ ...f, left: f.left - left, top: f.top - top })),
    width,
    height,
  };
}

/** A bob of a still, its sheet coloured by a composed palette where the sheet's own would draw it wrong:
 *  a human's body and head are indexed, and only the palette the map composes colours them. */
type ServedLayer = PictureLayer & { readonly palette?: string };

/** A picture's layers, or how to find them once the sheets they may come from are known. */
type PictureLayers = readonly ServedLayer[] | (() => Promise<readonly ServedLayer[] | null>);

/** Stills composed from the served sheets, kept as small images: a page is coloured once for its first
 *  picture and closed soon after the last, so an open tab holds pictures, not pages. */
function createServedPictures() {
  const pictures = createStaticPictures();
  const pages = new ColouredPages();
  const drawing = new Map<string, Promise<StaticPicture | null>>();
  const latest = new WeakMap<HTMLImageElement, string>();

  const compose = async (
    key: string,
    layersOf: PictureLayers,
    size: number,
    maxScale: number | undefined,
  ): Promise<StaticPicture | null> => {
    const layers = typeof layersOf === 'function' ? await layersOf() : layersOf;
    if (layers === null) return null;
    const stems = [...new Set(layers.map((layer) => layer.stem))];
    const atlases = new Map<string, AtlasManifest | null>(
      await Promise.all(stems.map(async (stem) => [stem, await servedAtlas(stem)] as const)),
    );
    const placed = placeLayers(layers, (layer) =>
      atlases.get(layer.stem)?.frames.find((frame) => frame.bobId === layer.bob),
    );
    if (placed === null) return null;
    const held: string[] = [];
    const sheetKey = (layer: ServedLayer): string => `${layer.stem}:${layer.palette ?? ''}`;
    const sheetOf = async (layer: ServedLayer): Promise<readonly [string, CanvasImageSource | null]> => {
      const atlas = atlases.get(layer.stem);
      if (atlas === undefined || atlas === null) return [sheetKey(layer), null];
      const page = pages.acquire(layer.palette === undefined ? atlas : { ...atlas, palette: layer.palette });
      held.push(page.key);
      return [sheetKey(layer), await page.bitmap];
    };
    try {
      const distinct = new Map(layers.map((layer) => [sheetKey(layer), layer]));
      const sheets = new Map(await Promise.all([...distinct.values()].map(sheetOf)));
      const fit = thumbFit(placed, size, maxScale);
      const scale = fit.dw / placed.width;
      return pictures.picture(key, size, size, (ctx) => {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        for (const { layer, rect, left, top } of placed.frames) {
          const sheet = sheets.get(sheetKey(layer));
          if (sheet === undefined || sheet === null) continue;
          ctx.drawImage(
            sheet,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            fit.dx + left * scale,
            fit.dy + top * scale,
            rect.width * scale,
            rect.height * scale,
          );
        }
      });
    } finally {
      for (const page of held) pages.release(page);
    }
  };

  return (
    image: HTMLImageElement,
    key: string,
    layers: PictureLayers,
    boxPx: number,
    maxScale?: number,
  ): void => {
    const size = boxPx * THUMB_BACKING_SCALE;
    const drawnKey = `${key}:${size}`;
    latest.set(image, drawnKey);
    let pending = drawing.get(drawnKey);
    if (pending === undefined) {
      pending = compose(drawnKey, layers, size, maxScale);
      drawing.set(drawnKey, pending);
    }
    pending
      .then((picture) => {
        if (picture === null) drawing.delete(drawnKey);
        else if (latest.get(image) === drawnKey) showPicture(image, picture);
      })
      .catch((error: unknown) => {
        drawing.delete(drawnKey);
        diag.warn('hud', `knowledge picture ${key}: ${String(error)}`);
      });
  };
}

/** The standing vehicle of the first of `rows` that draws one; null for no rows. */
function standingVehicle(
  rows: readonly VehicleGraphics[],
): (() => Promise<readonly PictureLayer[] | null>) | null {
  if (rows.length === 0) return null;
  return async () => {
    const frame = await standingVehicleFrame(rows);
    return frame === null ? null : [{ stem: frame.stem, bob: frame.bobId, x: 0, y: 0 }];
  };
}

/** A vehicle yard is pictured as the vehicle it builds, as `tribe` draws it: its site is one shared
 *  shape for every vehicle of a kind (both ships stand on one hull). Null for any other building. */
function vehiclePicture(
  ir: ContentIr,
  typeId: number,
  tribe: number,
): (() => Promise<readonly PictureLayer[] | null>) | null {
  const spawned = ir.buildings?.find((building) => building.typeId === typeId)?.vehicleType;
  if (spawned === undefined) return null;
  return standingVehicle(vehiclePictureRows(ir, ir.vehicles ?? [], spawned, tribe));
}

/** The board a signpost's picture shows, the one pointing right of the post: bob 1 points away from the
 *  camera and the boards sweep clockwise in 20° steps. An editor design value. */
const SIGNPOST_PICTURE_BOARD = 5;

/** How a person's picture is dressed: in player colour `player` and in the map's palette recipes
 *  `recipes`, laid in order over his look as the map lays a group's. */
export interface PersonLook {
  readonly player?: number | undefined;
  readonly recipes: readonly string[];
}

/** Stills of the units a seat owns besides its buildings, from the served sheets as the map draws them. */
export interface UnitPictures {
  /** A person of job `jobType` standing as people `tribe` draws it, facing the reader, its palette
   *  composed as the map composes it in a neutral team colour, or in `look`'s. */
  person(image: HTMLImageElement, jobType: number, tribe: number, boxPx: number, look?: PersonLook): boolean;
  /** A vehicle of `vehicleType` standing as people `tribe` draws it, else as another people does. */
  vehicle(image: HTMLImageElement, vehicleType: number, tribe: number, boxPx: number): boolean;
  /** A signpost, a post with one board, in the single-colour bake. */
  signpost(image: HTMLImageElement, boxPx: number): boolean;
}

/** {@link UnitPictures} of the served IR, each composed the first time a caller asks and kept. A person
 *  keeps the game's scale, as an animal does, so a child stands smaller than a grown man. */
export function createUnitPictures(ir: ContentIr): UnitPictures {
  const paint = createServedPictures();
  const book = humanPaletteBook(ir);
  return {
    person(image, jobType, tribe, boxPx, look) {
      const film = knowledgeFilm(ir, book, { kind: 'job', jobType, tribe, action: 'walk' });
      if (film === null) return false;
      const { identity } = film;
      const worn =
        look === undefined || identity === undefined
          ? film
          : {
              ...film,
              identity: { ...identity, player: look.player ?? identity.player, scripted: look.recipes },
            };
      // The head's bob shares the body's anchor, as the map draws them.
      const layers = async () =>
        (await filmStill(worn, book))?.map((layer) => ({ ...layer, x: 0, y: 0 })) ?? null;
      const dressed = look === undefined ? '' : `:${look.player ?? ''}:${look.recipes.join('+')}`;
      paint(image, `person:${jobType}:${tribe}${dressed}`, layers, boxPx, THUMB_BACKING_SCALE);
      return true;
    },
    vehicle(image, vehicleType, tribe, boxPx) {
      // An empty type table keeps the type itself: a cart placed without its ox stands without it.
      const layers = standingVehicle(vehiclePictureRows(ir, [], vehicleType, tribe));
      if (layers === null) return false;
      paint(image, `vehicle-unit:${vehicleType}:${tribe}`, layers, boxPx);
      return true;
    },
    signpost(image, boxPx) {
      const layers = [GUIDEPOST_POST_BOB, SIGNPOST_PICTURE_BOARD].map((bob) => ({
        stem: GUIDEPOST_ATLAS_BAKED,
        bob,
        x: 0,
        y: 0,
      }));
      paint(image, 'signpost', layers, boxPx, THUMB_BACKING_SCALE);
      return true;
    },
  };
}

export interface KnowledgeArtInputs {
  /** The served IR (`loadIr()`); null leaves every picture empty and no film. */
  readonly ir: ContentIr | null;
  /** `createGoodIconPainter`: the HUD's in a game, `createGoodIconPainter(null, content)` in the menu. */
  readonly goodIcon: GoodIconPainter;
  /** The running map's thumbnails, whose pages are decoded already; absent in the main menu. A type or
   *  tribe the map's sheet lacks is composed from the served sheets either way. */
  readonly thumbs?: BuildingThumbs;
}

/** The pictures of the Knowledge window. Everything but the optional `thumbs` reads served sheets through
 *  a canvas and a worker, without a GPU context, so the menu and a game show the same art. */
export function createKnowledgeArt({ ir, goodIcon, thumbs }: KnowledgeArtInputs): KnowledgeArt {
  if (ir === null) {
    return { goodIcon, buildingThumb: () => false, animalPicture: () => false, motion: null };
  }
  const paint = createServedPictures();
  return {
    goodIcon,
    buildingThumb: (image, typeId, boxPx, tribe) => {
      const layers = buildingPicture(ir, typeId, tribe);
      const vehicle = vehiclePicture(ir, typeId, tribe);
      if (vehicle !== null) {
        paint(image, `vehicle:${typeId}:${tribe}`, async () => (await vehicle()) ?? layers, boxPx);
        return true;
      }
      if (layers === null) return false;
      // A wonder's parts are not one sheet frame, so only a plain body can come from the map's sheet.
      const plain = layers.length === 1 && thumbs?.holds(typeId, tribe) === true;
      if (plain && thumbs?.paint(image, typeId, boxPx, tribe) === true) return true;
      paint(image, `building:${typeId}:${tribe}`, layers, boxPx);
      return true;
    },
    animalPicture: (image, animalTribe, boxPx) => {
      const bob = animalPictureBob(ir, animalTribe);
      if (bob === null) return false;
      // A hen stays a hen: a sprite never grows to its box, so the animals keep their sizes to each other.
      const layers = [{ stem: bob.stem, bob: bob.bobId, x: 0, y: 0 }];
      paint(image, `animal:${animalTribe}`, layers, boxPx, THUMB_BACKING_SCALE);
      return true;
    },
    motion: createKnowledgeMotion(ir),
  };
}
