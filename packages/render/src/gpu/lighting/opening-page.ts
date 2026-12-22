import { Rectangle, Texture } from 'pixi.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import { paintOpening } from '../../data/lighting/night-openings.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import type { ResolvedLayer } from '../sprite-pool/layers/resolved-layer.js';
import { readable2dContext } from '../textures/drawable-resource.js';
import { frameImageData } from '../textures/recoloured-pages.js';
import { WrittenPageSource } from '../textures/written-page-source.js';

const PAGE_SIDE = 1024;
/** A match draws a few nations' houses, whose openings take a part of one page; past the last one a body
 *  shows no lit opening. */
const MAX_PAGES = 4;
/** Clear px round a painted opening, which also part it from its neighbours on the page. */
export const OPENING_PAD = 1;

type PageContext = NonNullable<ReturnType<typeof readable2dContext>>;

interface OpeningPage {
  readonly ctx: PageContext;
  readonly source: WrittenPageSource;
  /** The shelf being filled: its next free column, its top and its height so far. */
  x: number;
  y: number;
  shelf: number;
}

/** The lit openings of the drawn bodies, painted once per body frame onto pages they share, so a town's
 *  windows draw in its houses' own batches. Nothing is evicted: the content bounds what can be drawn. */
export class OpeningPages {
  private readonly pages: OpeningPage[] = [];
  private readonly painted = new Map<AtlasFrame, readonly Texture[]>();

  /** One texture per opening of the body `layer` draws, in their order, each {@link OPENING_PAD} px larger
   *  a side than its opening; none when the body's pixels cannot be read. */
  get(layer: Pick<ResolvedLayer, 'source' | 'frame'>, lights: BodyLights): readonly Texture[] {
    let textures = this.painted.get(layer.frame);
    if (textures === undefined) {
      textures = this.paint(layer, lights);
      this.painted.set(layer.frame, textures);
    }
    return textures;
  }

  private paint(
    { source, frame }: Pick<ResolvedLayer, 'source' | 'frame'>,
    { openings }: BodyLights,
  ): readonly Texture[] {
    const scratch = readable2dContext(frame.width, frame.height);
    const image = scratch === null ? null : frameImageData(scratch, source, frame, 0, 0);
    if (image === null) return [];
    const body = {
      rgba: image.data,
      width: frame.width,
      height: frame.height,
      left: frame.offsetX,
      top: frame.offsetY,
    };
    const textures: Texture[] = [];
    const touched = new Set<OpeningPage>();
    for (const opening of openings) {
      const width = opening.bounds.width + OPENING_PAD * 2;
      const height = opening.bounds.height + OPENING_PAD * 2;
      const slot = this.reserve(width, height);
      if (slot === null) return [];
      const { page, x, y } = slot;
      page.ctx.putImageData(new ImageData(paintOpening(body, opening, OPENING_PAD), width, height), x, y);
      page.source.markWritten(x, y, width, height);
      touched.add(page);
      textures.push(new Texture({ source: page.source, frame: new Rectangle(x, y, width, height) }));
    }
    for (const page of touched) page.source.update();
    return textures;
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
    for (const textures of this.painted.values()) for (const texture of textures) texture.destroy();
    this.painted.clear();
    for (const page of this.pages) page.source.destroy();
    this.pages.length = 0;
  }
}
