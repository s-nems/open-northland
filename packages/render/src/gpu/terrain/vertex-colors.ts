import { BufferImageSource, type TextureSource } from 'pixi.js';
import type { CellBox } from '../../data/terrain/cell-box.js';

const RGB = 3;
const RGBA = 4;
const NEUTRAL = 1;

/**
 * The GLSL of a ground vertex's RGB multiplier: its cell's texel of `uTints`, neutral for a cell off the
 * map. `uTints` holds the map's cells, or one neutral texel while no cell is tinted. High precision, so
 * a vertex reads the stored float exactly.
 */
export const CELL_TINT_GLSL = `
  uniform highp sampler2D uTints;
  vec3 cellTint(ivec2 cell) {
    ivec2 cells = textureSize(uTints, 0);
    if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, cells))) return vec3(1.0);
    return texelFetch(uTints, cell, 0).rgb;
  }
`;

function tintTexture(texels: Float32Array, columns: number, rows: number): BufferImageSource {
  return new BufferImageSource({
    resource: texels,
    width: columns,
    height: rows,
    format: 'rgba32float',
    // A float texture filtered linearly is incomplete without an extension; the shader fetches texels.
    scaleMode: 'nearest',
    alphaMode: 'no-premultiply-alpha',
    label: 'ground tints',
  });
}

const neutralTexture = (): BufferImageSource => tintTexture(new Float32Array(RGBA).fill(NEUTRAL), 1, 1);

/**
 * The terrain's script tints: an RGB multiplier per map cell, held on its corner node
 * `(2c + (r & 1), 2r)`, so the GPU shades each triangle between its corner colours. The ground shaders
 * read them per vertex from one texture of the map's cells, allocated once a cell first differs from
 * neutral; until then one neutral texel stands in, so a map without script tints holds none.
 */
export class TerrainVertexColors {
  private columns = 0;
  private rows = 0;
  /** RGBA per cell, the texture's data; null while every cell is neutral. */
  private texels: Float32Array | null = null;
  private source = neutralTexture();

  /** `rebind` takes the texture the shaders read whenever it is replaced. */
  constructor(private readonly rebind: (texture: TextureSource) => void) {}

  get texture(): TextureSource {
    return this.source;
  }

  /** Start a map of `columns` x `rows` cells, every one neutral. */
  reset(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    if (this.texels === null) return;
    this.texels = null;
    this.replace(neutralTexture());
  }

  /**
   * Take `cellColors` (RGB per map cell, row-major) for every cell whose multiplier differs from the
   * last applied one, and upload the rows that changed. With `within`, only its cells are compared, so
   * an edit of a box costs the box: the caller vouches that no cell outside it changed.
   */
  apply(cellColors: Float32Array, within?: CellBox): void {
    const { columns, rows } = this;
    const count = Math.min(columns * rows, Math.floor(cellColors.length / RGB));
    const firstRow = within === undefined ? 0 : Math.max(0, within.minRow);
    const lastRow = within === undefined ? rows - 1 : Math.min(rows - 1, within.maxRow);
    const firstColumn = within === undefined ? 0 : Math.max(0, within.minCol);
    const lastColumn = within === undefined ? columns - 1 : Math.min(columns - 1, within.maxCol);
    let texels = this.texels;
    const allocated = texels === null;
    let minRow = rows;
    let maxRow = -1;
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const cell = row * columns + column;
        if (cell >= count) break;
        const from = cell * RGB;
        const r = cellColors[from] ?? NEUTRAL;
        const g = cellColors[from + 1] ?? NEUTRAL;
        const b = cellColors[from + 2] ?? NEUTRAL;
        const at = cell * RGBA;
        if (texels === null) {
          if (r === NEUTRAL && g === NEUTRAL && b === NEUTRAL) continue;
          texels = new Float32Array(columns * rows * RGBA).fill(NEUTRAL);
        } else if (texels[at] === r && texels[at + 1] === g && texels[at + 2] === b) continue;
        texels[at] = r;
        texels[at + 1] = g;
        texels[at + 2] = b;
        minRow = Math.min(minRow, row);
        maxRow = Math.max(maxRow, row);
      }
    }
    if (texels === null || minRow > maxRow) return;
    if (allocated) {
      this.texels = texels;
      this.replace(tintTexture(texels, columns, rows));
      return;
    }
    this.source.update(minRow * columns, (maxRow + 1) * columns);
  }

  private replace(source: BufferImageSource): void {
    const old = this.source;
    this.source = source;
    this.rebind(source);
    old.destroy();
  }
}
