import type { GlTexture, TextureSource } from 'pixi.js';

/**
 * Bytes of atlas pages one drawn frame hands the GPU beside its first page, which goes whatever its size.
 * An upload blocks the page thread, and a jump of the view to an unseen town asks for tens of megabytes at
 * once. Approximation: the largest pages hold about twice this.
 */
const UPLOAD_BYTES_PER_FRAME = 8 * 1024 * 1024;

/** What becomes of one GPU copy of a page asked for: uploaded now, left blank for a later frame, or kept as
 *  it stands, as the copies another renderer holds are while one copy is served. */
export type PageUpload = 'now' | 'later' | 'keep';

/**
 * Which atlas pages a frame uploads as it first draws them, and which wait for the next frames, standing
 * blank meanwhile: what draws from a waiting page shows nothing for those frames. Only a page asked for
 * inside {@link whileDrawing} may wait. Any other draw, such as a bake that keeps what it drew, gets its
 * page whole, and takes the waiting ones first through {@link finish}. Each renderer holds a copy of its
 * own of a page, so what waits is the copy.
 */
export class PageUploadBudget<Copy extends object, Page extends object> {
  /** The blank copies, longest waiting first. */
  private readonly waiting = new Map<Copy, { readonly page: Page; readonly bytes: number }>();
  /** The waiting copy being uploaded, whose page tells every renderer. */
  private served: Copy | null = null;
  private spent = 0;
  private drawing = false;

  /** `upload` has the renderers of a page ask {@link takes} for their copies again. */
  constructor(
    private readonly upload: (page: Page) => void,
    private readonly bytesPerFrame: number = UPLOAD_BYTES_PER_FRAME,
  ) {}

  /** What to do with `copy` of `page`, `bytes` large. */
  takes(copy: Copy, page: Page, bytes: number): PageUpload {
    if (this.served !== null && this.served !== copy) return 'keep';
    if (this.drawing && !this.fits(bytes)) {
      this.waiting.set(copy, { page, bytes });
      return 'later';
    }
    this.waiting.delete(copy);
    this.spent += bytes;
    return 'now';
  }

  /** Opens a drawn frame with the copies that wait, longest first, until its bytes are spent. */
  beginFrame(): void {
    this.spent = 0;
    for (const [copy, { page, bytes }] of [...this.waiting]) {
      if (!this.fits(bytes)) return;
      this.serve(copy, page);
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

  /** Uploads every waiting copy. */
  finish(): void {
    for (const [copy, { page }] of [...this.waiting]) this.serve(copy, page);
  }

  /** Whether a copy of `page` still stands blank. */
  waits(page: Page): boolean {
    for (const waiting of this.waiting.values()) if (waiting.page === page) return true;
    return false;
  }

  /** The copies of `page` left the GPU. */
  forget(page: Page): void {
    for (const [copy, waiting] of [...this.waiting]) if (waiting.page === page) this.waiting.delete(copy);
  }

  private serve(copy: Copy, page: Page): void {
    // A copy whose renderer is gone answers nothing, and waits no more.
    this.waiting.delete(copy);
    this.served = copy;
    try {
      this.upload(page);
    } finally {
      this.served = null;
    }
  }

  private fits(bytes: number): boolean {
    return this.spent === 0 || this.spent + bytes <= this.bytesPerFrame;
  }
}

/** The pages of every renderer. A waiting page tells its renderers of an update, which uploads it. */
export const pageUploads = new PageUploadBudget<GlTexture, TextureSource>((page) =>
  page.emit('update', page),
);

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
