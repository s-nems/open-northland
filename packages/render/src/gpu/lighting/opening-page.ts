import { Rectangle, Texture, type TextureSource } from 'pixi.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import { paintOpenings } from '../../data/lighting/opening-paint.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import { isPixelArtSource, markMagnifiedTexture, markPixelArtSource } from '../pixel-art/registry.js';
import type { ResolvedLayer } from '../sprite-pool/layers/resolved-layer.js';
import { readable2dContext } from '../textures/drawable-resource.js';
import { setPageSampling } from '../textures/page-sampling.js';
import { frameImageData } from '../textures/recoloured-pages.js';
import { WrittenPageSource } from '../textures/written-page-source.js';

const PAGE_SIDE = 1024;
/** A page holds about twenty houses' pictures, and a match draws a few nations' houses; past the last one a
 *  body shows no lit opening. */
const MAX_PAGES = 8;
/** How many bodies are painted in one frame at most, a few ms for a big one: a town first seen at night
 *  lights up over the next frames instead of stalling one. */
const PAINTED_PER_FRAME = 1;
/** Clear px between two pictures on a page. */
const PICTURE_GAP = 1;

type PageContext = NonNullable<ReturnType<typeof readable2dContext>>;

interface OpeningPage {
  readonly ctx: PageContext;
  readonly source: WrittenPageSource;
  /** A body page it was painted from, whose sampling it follows. */
  body?: TextureSource;
  /** The shelf being filled: its next free column, its top and its height so far. */
  x: number;
  y: number;
  shelf: number;
}

/** A group of lit openings as painted, and its picture's place from the body's draw anchor, body px. */
export interface PaintedOpenings {
  readonly texture: Texture;
  readonly left: number;
  readonly top: number;
}

/** The px of `frame`, or null when its page cannot be read back: a closed or a foreign image throws. */
function bodyPixels(source: TextureSource, frame: AtlasFrame): ImageData | null {
  if (frame.width <= 0 || frame.height <= 0) return null;
  const scratch = readable2dContext(frame.width, frame.height);
  if (scratch === null) return null;
  try {
    return frameImageData(scratch, source, frame, 0, 0);
  } catch {
    return null;
  }
}

/** The lit openings of the drawn bodies, painted once per body frame onto pages they share, so a town's
 *  windows draw in its houses' own batches. Nothing is evicted: the content bounds what can be drawn. */
export class OpeningPages {
  private readonly pages: OpeningPage[] = [];
  private readonly painted = new Map<AtlasFrame, Map<BodyLights, readonly PaintedOpenings[]>>();

  /** Bodies left to paint this frame. */
  private left = PAINTED_PER_FRAME;

  beginFrame(): void {
    this.left = PAINTED_PER_FRAME;
    // The zoom and the art filter flip the body pages' sampling.
    for (const { source, body } of this.pages) {
      if (body === undefined || body.destroyed || source.scaleMode === body.scaleMode) continue;
      setPageSampling(source, body.scaleMode);
    }
  }

  /** One picture per opening group of the body `layer` draws, in their order; none when the body's pixels
   *  cannot be read, and undefined when its turn comes in a later frame. */
  get(
    layer: Pick<ResolvedLayer, 'source' | 'frame'>,
    lights: BodyLights,
  ): readonly PaintedOpenings[] | undefined {
    let ofFrame = this.painted.get(layer.frame);
    if (ofFrame === undefined) {
      ofFrame = new Map();
      this.painted.set(layer.frame, ofFrame);
    }
    let pictures = ofFrame.get(lights);
    if (pictures === undefined) {
      if (this.left === 0) return undefined;
      this.left--;
      pictures = this.paint(layer, lights);
      ofFrame.set(lights, pictures);
    }
    return pictures;
  }

  private paint(
    { source, frame }: Pick<ResolvedLayer, 'source' | 'frame'>,
    { groups }: BodyLights,
  ): readonly PaintedOpenings[] {
    const image = bodyPixels(source, frame);
    if (image === null) return [];
    const body = {
      rgba: image.data,
      width: frame.width,
      height: frame.height,
      left: frame.offsetX,
      top: frame.offsetY,
    };
    const pictures: PaintedOpenings[] = [];
    const touched = new Set<OpeningPage>();
    for (const group of groups) {
      const { rgba, width, height, left, top } = paintOpenings(body, group);
      const slot = this.reserve(width + PICTURE_GAP, height + PICTURE_GAP);
      if (slot === null) break;
      const { page, x, y } = slot;
      page.ctx.putImageData(new ImageData(rgba, width, height), x, y);
      page.source.markWritten(x, y, width, height);
      touched.add(page);
      const texture = new Texture({ source: page.source, frame: new Rectangle(x, y, width, height) });
      if (isPixelArtSource(source)) {
        page.body = source;
        setPageSampling(page.source, source.scaleMode);
        markPixelArtSource(page.source);
        markMagnifiedTexture(texture);
      }
      pictures.push({ texture, left, top });
    }
    for (const page of touched) page.source.update();
    return pictures;
  }

  private reserve(width: number, height: number): { page: OpeningPage; x: number; y: number } | null {
    if (width > PAGE_SIDE || height > PAGE_SIDE) return null;
    const last = this.pages[this.pages.length - 1];
    if (last !== undefined) {
      if (last.x + width > PAGE_SIDE) {
        last.y += last.shelf;
        last.x = 0;
        last.shelf = 0;
      }
      if (last.y + height <= PAGE_SIDE) {
        const slot = { page: last, x: last.x, y: last.y };
        last.x += width;
        last.shelf = Math.max(last.shelf, height);
        return slot;
      }
    }
    if (this.pages.length >= MAX_PAGES) return null;
    const ctx = readable2dContext(PAGE_SIDE, PAGE_SIDE);
    if (ctx === null) return null;
    this.pages.push({ ctx, source: new WrittenPageSource(ctx.canvas), x: width, y: 0, shelf: height });
    const page = this.pages[this.pages.length - 1];
    return page === undefined ? null : { page, x: 0, y: 0 };
  }

  destroy(): void {
    for (const ofFrame of this.painted.values())
      for (const pictures of ofFrame.values()) for (const { texture } of pictures) texture.destroy();
    this.painted.clear();
    for (const page of this.pages) page.source.destroy();
    this.pages.length = 0;
  }
}
