import { Rectangle, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DrawTable, type TableQuad } from '../../../src/gpu/still-mesh/draw-table.js';

const PAGES = 3;
const SIZE = 8;

const page = (): TextureSource => new TextureSource({ width: SIZE, height: SIZE });
const frameOn = (source: TextureSource): Texture =>
  new Texture({ source, frame: new Rectangle(0, 0, SIZE / 2, SIZE / 2) });
/** A quad no table has placed yet. */
const NO_SLOT = -1;
type PlacedQuad = { -readonly [K in keyof TableQuad]: TableQuad[K] };
const quadOf = (texture: Texture): PlacedQuad => ({
  sprite: { texture },
  lutTexture: null,
  lut: undefined,
  table: null,
  textureId: NO_SLOT,
});
describe('DrawTable', () => {
  it('lists a page again whose slot a fill dropped, though a quad still names that slot', () => {
    const table = new DrawTable(PAGES, () => {});
    const [first, second] = [quadOf(frameOn(page())), quadOf(frameOn(page()))];
    /** Joins as a quad's owner does, noting where the table put its page. */
    const place = (quad: PlacedQuad): number | null => {
      const slot = table.join(quad);
      quad.table = table;
      quad.textureId = slot ?? NO_SLOT;
      return slot;
    };
    expect([place(first), place(second)]).toEqual([0, 1]);
    table.finish();
    table.begin();
    expect(place(first)).toBe(0);
    table.finish();
    expect(table.count).toBe(1);
    table.begin();
    expect(table.fits([second])).toBe(true);
    expect(place(second)).toBe(1);
    expect(table.count).toBe(2);
  });

  it('fits no quad drawing from a destroyed page', () => {
    const table = new DrawTable(PAGES, () => {});
    const gone = page();
    const quad = quadOf(frameOn(gone));
    gone.destroy();
    expect(table.fits([quad])).toBe(false);
  });

  it('gives a new page the slot of one the fill has not claimed once the table is full', () => {
    const table = new DrawTable(PAGES, () => {});
    const [a, b, c, d] = [page(), page(), page(), page()];
    for (const source of [a, b, c]) table.join(quadOf(frameOn(source)));
    table.finish();
    table.begin();
    expect(table.fits([quadOf(frameOn(c)), quadOf(frameOn(d))])).toBe(true);
    expect([c, d].map((source) => table.join(quadOf(frameOn(source))))).toEqual([2, 0]);
    expect(table.fits([quadOf(frameOn(a)), quadOf(frameOn(b))])).toBe(false);
    expect(table.join(quadOf(frameOn(b)))).toBe(1);
    expect(table.join(quadOf(frameOn(a)))).toBeNull();
  });

  it('points an unclaimed slot whose page was destroyed at a claimed page as a fill ends', () => {
    const table = new DrawTable(PAGES, () => {});
    const [a, b, c] = [page(), page(), page()];
    for (const source of [a, b, c]) table.join(quadOf(frameOn(source)));
    table.finish();
    table.begin();
    for (const source of [a, c]) table.join(quadOf(frameOn(source)));
    b.destroy();
    table.finish();
    expect(table.count).toBe(PAGES);
    expect(table.textures.slice(0, PAGES)).toEqual([a, a, c]);
  });
});
