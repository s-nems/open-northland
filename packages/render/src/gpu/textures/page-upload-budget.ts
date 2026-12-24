import type { GlTexture, TextureSource } from 'pixi.js';

/**
 * Bytes of atlas pages one drawn frame hands the GPU beside its first page, which goes whatever its size.
 * An upload blocks the page thread, and a jump of the view to an unseen town asks for tens of megabytes at
 * once. Approximation: the largest pages hold about twice this.
 */
const UPLOAD_BYTES_PER_FRAME = 8 * 1024 * 1024;

/**
 * Which atlas pages a frame uploads as it first draws them, and which wait for the next frames, standing
 * blank meanwhile: what draws from a waiting page shows nothing for those frames. Only a page asked for
 * inside {@link whileDrawing} may wait. Any other draw, such as a bake that keeps what it drew, gets its
 * page whole, and takes the waiting ones first through {@link finish}.
 */
export class PageUploadBudget<Page extends object> {
  /** The waiting pages' bytes, longest waiting first. */
  private readonly waiting = new Map<Page, number>();
  private spent = 0;
  private drawing = false;

  /** `upload` hands a waiting page to the GPU, asking {@link takes} again. */
  constructor(
    private readonly upload: (page: Page) => void,
    private readonly bytesPerFrame: number = UPLOAD_BYTES_PER_FRAME,
  ) {}

  /** Whether `page` of `bytes` uploads now; false leaves it waiting. */
  takes(page: Page, bytes: number): boolean {
    if (this.drawing && !this.fits(bytes)) {
      this.waiting.set(page, bytes);
      return false;
    }
    this.waiting.delete(page);
    this.spent += bytes;
    return true;
  }

  /** Opens a drawn frame with the pages that wait, longest first, until its bytes are spent. */
  beginFrame(): void {
    this.spent = 0;
    for (const [page, bytes] of [...this.waiting]) {
      if (!this.fits(bytes)) return;
      this.waiting.delete(page);
      this.upload(page);
    }
  }

  /** Runs `draw`, whose pages past the frame's bytes wait. */
  whileDrawing(draw: () => void): void {
    this.drawing = true;
    try {
      draw();
    } finally {
      this.drawing = false;
    }
  }

  /** Uploads every waiting page. */
  finish(): void {
    for (const page of [...this.waiting.keys()]) {
      this.waiting.delete(page);
      this.upload(page);
    }
  }

  waits(page: Page): boolean {
    return this.waiting.has(page);
  }

  /** `page` left the GPU. */
  forget(page: Page): void {
    this.waiting.delete(page);
  }

  private fits(bytes: number): boolean {
    return this.spent === 0 || this.spent + bytes <= this.bytesPerFrame;
  }
}

/** The pages of every renderer. A waiting page tells its renderers of an update, which uploads it. */
export const pageUploads = new PageUploadBudget<TextureSource>((page) => page.emit('update', page));

/** Gives `glTexture` the size of `source` with every texel zero, transparent in each page format. */
export function allocateBlankPage(
  source: TextureSource,
  glTexture: GlTexture,
  gl: WebGL2RenderingContext,
): void {
  const { pixelWidth, pixelHeight } = source;
  gl.texImage2D(
    glTexture.target,
    0,
    glTexture.internalFormat,
    pixelWidth,
    pixelHeight,
    0,
    glTexture.format,
    glTexture.type,
    null,
  );
  glTexture.width = pixelWidth;
  glTexture.height = pixelHeight;
}
