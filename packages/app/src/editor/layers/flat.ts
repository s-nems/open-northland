import { BufferImageSource, Container, Mesh, Texture } from 'pixi.js';
import { type CellGrid, type CellRange, groundGeometry } from './cells.js';

const RGBA = 4;
const GREEN = 1;
const BLUE = 2;
const ALPHA = 3;
const OPAQUE = 0xff;
const BYTE = 0xff;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const TEXEL_CENTRE = 0.5;

/**
 * Each ground triangle's colour: an index into `palette` (`0xRRGGBB`) for triangle `half` of cell
 * (`col`, `row`).
 */
export interface FlatColours {
  readonly palette: readonly number[];
  colourOf(col: number, row: number, half: 'a' | 'b'): number;
}

/** A strip texture one texel per colour of `palette`, which a mesh samples by `(index + 0.5) / length`. */
export function paletteTexture(palette: readonly number[]): Texture {
  const pixels = new Uint8Array(Math.max(1, palette.length) * RGBA);
  palette.forEach((colour, index) => {
    const at = index * RGBA;
    pixels[at] = (colour >> RED_SHIFT) & BYTE;
    pixels[at + GREEN] = (colour >> GREEN_SHIFT) & BYTE;
    pixels[at + BLUE] = colour & BYTE;
    pixels[at + ALPHA] = OPAQUE;
  });
  return new Texture({
    source: new BufferImageSource({
      resource: pixels,
      width: Math.max(1, palette.length),
      height: 1,
      scaleMode: 'nearest',
    }),
  });
}

/** „Rodzaje podłoża”: every ground triangle in its ground's flat colour, over the shaded and tinted
 *  ground, so where one kind of ground meets another reads at a glance. */
export interface FlatLayer {
  readonly container: Container;
  draw(range: CellRange): void;
  dispose(): void;
}

export function createFlatLayer(cells: CellGrid, colours: FlatColours): FlatLayer {
  const texture = paletteTexture(colours.palette);
  const width = Math.max(1, colours.palette.length);
  const container = new Container();
  let mesh: Mesh | null = null;
  return {
    container,
    draw(range) {
      const geometry = groundGeometry(
        range,
        cells,
        (col, row, half) => (colours.colourOf(col, row, half) + TEXEL_CENTRE) / width,
      );
      if (mesh === null) {
        mesh = new Mesh({ geometry, texture });
        container.addChild(mesh);
        return;
      }
      const previous = mesh.geometry;
      mesh.geometry = geometry;
      previous.destroy();
    },
    dispose() {
      mesh?.geometry.destroy();
      container.destroy({ children: true });
      texture.destroy(true);
    },
  };
}
