import { BufferImageSource, Rectangle, Texture } from 'pixi.js';

/** Frames of one size painted by our own code, side by side in rows, as premultiplied RGBA bytes. */
export interface SheetPainting {
  readonly pixels: Uint8Array;
  /** Texels a frame measures. */
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** 1 when absent, as is {@link rows}. */
  readonly columns?: number;
  readonly rows?: number;
  /** `linear` when absent. */
  readonly scaleMode?: 'linear' | 'nearest';
}

/**
 * The textures of a painted sheet, painted on first use: a game that never shows them never builds them.
 * The bytes stay in memory, from which Pixi uploads the sheet again after a lost context.
 */
export class PaintedSheet {
  private source: BufferImageSource | undefined;
  private readonly frames: Texture[] = [];

  constructor(private readonly paint: () => SheetPainting) {}

  /** Frame `index`, counted along the rows. */
  frame(index = 0): Texture {
    if (this.source === undefined) this.build();
    return this.frames[index] ?? Texture.EMPTY;
  }

  /** Free the textures; the sprites that draw them go first. */
  destroy(): void {
    for (const frame of this.frames) frame.destroy();
    this.frames.length = 0;
    this.source?.destroy();
    this.source = undefined;
  }

  private build(): void {
    const { pixels, frameWidth, frameHeight, columns = 1, rows = 1, scaleMode = 'linear' } = this.paint();
    const source = new BufferImageSource({
      resource: pixels,
      width: frameWidth * columns,
      height: frameHeight * rows,
      alphaMode: 'premultiplied-alpha',
      scaleMode,
    });
    this.source = source;
    for (let row = 0; row < rows; row++)
      for (let column = 0; column < columns; column++)
        this.frames.push(
          new Texture({
            source,
            frame: new Rectangle(column * frameWidth, row * frameHeight, frameWidth, frameHeight),
          }),
        );
  }
}
