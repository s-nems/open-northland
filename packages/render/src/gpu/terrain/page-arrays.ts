import {
  ExtensionType,
  extensions,
  type GLTextureUploader,
  type GlRenderingContext,
  type GlTexture,
  TextureSource,
  type TextureStyle,
  type TextureStyleOptions,
} from 'pixi.js';

/** WebGL 2's guaranteed `MAX_ARRAY_TEXTURE_LAYERS`: an array never holds more pages. */
const MAX_PAGE_LAYERS = 256;
/** Layers allocated past the pages an array holds when it is allocated, so the pages an edit brings in
 *  seldom outgrow it. */
const LAYER_HEADROOM = 8;
const UPLOAD_METHOD = 'ground-page-array';
/** Pixi's uploaders take WebGL 2 on this version number. */
const WEBGL2 = 2;

/** One GPU copy of an array: the layers it allocated, and per layer 1 once its page is uploaded. */
interface ArrayUpload {
  readonly layers: number;
  readonly uploaded: Uint8Array;
}

const uploads = new WeakMap<GlTexture, ArrayUpload>();

/** The pages one array can hold together: alike in size, format, mip chain and sampler, the last
 *  named by Pixi's id of a style's settings. */
function shapeOf(page: TextureSource): string {
  return [
    page.pixelWidth,
    page.pixelHeight,
    page.format,
    page.autoGenerateMipmaps,
    page.mipLevelCount,
    page.style._resourceId,
  ].join(' ');
}

/** The settings of `style`, for a source of its own that samples alike. */
function samplerOptions(style: TextureStyle): TextureStyleOptions {
  const options: TextureStyleOptions = { maxAnisotropy: style.maxAnisotropy };
  if (style.addressModeU !== undefined) options.addressModeU = style.addressModeU;
  if (style.addressModeV !== undefined) options.addressModeV = style.addressModeV;
  if (style.addressModeW !== undefined) options.addressModeW = style.addressModeW;
  if (style.magFilter !== undefined) options.magFilter = style.magFilter;
  if (style.minFilter !== undefined) options.minFilter = style.minFilter;
  if (style.mipmapFilter !== undefined) options.mipmapFilter = style.mipmapFilter;
  if (style.lodMinClamp !== undefined) options.lodMinClamp = style.lodMinClamp;
  if (style.lodMaxClamp !== undefined) options.lodMaxClamp = style.lodMaxClamp;
  if (style.compare !== undefined) options.compare = style.compare;
  return options;
}

/**
 * Ground pages of one shape as layers of a WebGL 2 texture array, so a ground mesh binds one texture
 * whatever pages it draws. A page takes the next layer on first sight. The GPU copy is allocated at
 * its first bind for the pages known then, and a layer is uploaded once a cull shows a mesh drawing
 * it, so a map uploads the pages of the blocks it shows. The pages keep their own sources, which stay
 * off the GPU unless something else draws them.
 */
export class GroundPageArray extends TextureSource {
  private readonly shape: string;
  private readonly held: TextureSource[] = [];
  private readonly layers = new Map<TextureSource, number>();
  /** Per layer, whether a built mesh draws it. */
  private readonly wanted: boolean[] = [];

  constructor(first: TextureSource) {
    super({
      width: first.pixelWidth,
      height: first.pixelHeight,
      format: first.format,
      viewDimension: '2d-array',
      autoGenerateMipmaps: first.autoGenerateMipmaps,
      mipLevelCount: first.mipLevelCount,
      // Every page here samples alike, so the array samples as its first page.
      ...samplerOptions(first.style),
      // Drawn whenever the ground is; it leaves the GPU with its map.
      autoGarbageCollect: false,
      label: 'ground pages',
    });
    this.shape = shapeOf(first);
    this.uploadMethodId = UPLOAD_METHOD;
  }

  /** The pages held, each at its layer. */
  get pages(): readonly TextureSource[] {
    return this.held;
  }

  /** Whether `page` can take a layer here. */
  accepts(page: TextureSource): boolean {
    return this.layers.has(page) || (this.held.length < MAX_PAGE_LAYERS && shapeOf(page) === this.shape);
  }

  /** The layer of `page`, assigned on first sight; the caller checks {@link accepts} first. */
  layerOf(page: TextureSource): number {
    let layer = this.layers.get(page);
    if (layer === undefined) {
      layer = this.held.length;
      this.held.push(page);
      this.wanted.push(false);
      this.layers.set(page, layer);
    }
    return layer;
  }

  /** Mark `layers` as drawn by a mesh shown; a GPU copy uploads the new ones now. */
  want(layers: Iterable<number>): void {
    let added = false;
    for (const layer of layers) {
      if (this.wanted[layer] !== false) continue;
      this.wanted[layer] = true;
      added = true;
    }
    if (added) this.update();
  }

  /** Allocate `glTexture`, bound to `gl`'s array target, for every page held and some to spare once
   *  it lacks a layer, then upload the wanted pages it lacks. */
  upload(glTexture: GlTexture, gl: GlRenderingContext): void {
    let upload = uploads.get(glTexture);
    if (upload === undefined || upload.layers < this.held.length) {
      const layers = Math.min(MAX_PAGE_LAYERS, this.held.length + LAYER_HEADROOM);
      this.arrayLayerCount = layers;
      let width = this.pixelWidth;
      let height = this.pixelHeight;
      for (let level = 0; level < this.mipLevelCount; level++) {
        gl.texImage3D(
          gl.TEXTURE_2D_ARRAY,
          level,
          glTexture.internalFormat,
          width,
          height,
          layers,
          0,
          glTexture.format,
          glTexture.type,
          null,
        );
        width = Math.max(width >> 1, 1);
        height = Math.max(height >> 1, 1);
      }
      glTexture.width = this.pixelWidth;
      glTexture.height = this.pixelHeight;
      upload = { layers, uploaded: new Uint8Array(layers) };
      uploads.set(glTexture, upload);
    }
    for (const [layer, page] of this.held.entries()) {
      if (this.wanted[layer] !== true || upload.uploaded[layer] === 1) continue;
      uploadLayer(gl, glTexture, layer, page);
      upload.uploaded[layer] = 1;
    }
  }
}

/**
 * Copy `page` into `layer`. An image premultiplies as Pixi's upload of the page itself would, so the
 * layer holds the bytes the page's own texture did; WebGL 2 refuses to premultiply a buffer's 3D
 * upload, so a buffer page goes as stored. The premultiply switch is left off, where Pixi set it for
 * an array target.
 */
function uploadLayer(gl: GlRenderingContext, glTexture: GlTexture, layer: number, page: TextureSource): void {
  const { resource } = page;
  const { pixelWidth: width, pixelHeight: height } = page;
  if (ArrayBuffer.isView(resource)) {
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      0,
      0,
      layer,
      width,
      height,
      1,
      glTexture.format,
      glTexture.type,
      resource,
    );
    return;
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, page.alphaMode === 'premultiply-alpha-on-upload');
  // Pixi types an image page's resource as its own ICanvas or image union, all of them TexImageSource.
  const image = resource as TexImageSource;
  gl.texSubImage3D(
    gl.TEXTURE_2D_ARRAY,
    0,
    0,
    0,
    layer,
    width,
    height,
    1,
    glTexture.format,
    glTexture.type,
    image,
  );
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
}

const PAGE_ARRAY_UPLOADER: GLTextureUploader = {
  id: UPLOAD_METHOD,
  upload(source, glTexture, gl, webGLVersion) {
    if (!(source instanceof GroundPageArray) || webGLVersion !== WEBGL2)
      throw new Error('A ground page array uploads on WebGL 2 only');
    source.upload(glTexture, gl);
  },
};

let uploaderRegistered = false;

/** Teach WebGL renderers the ground page array upload; a renderer copies its uploaders when it is
 *  built, so this runs before any is. */
export function registerGroundPageArrayUploader(): void {
  if (uploaderRegistered) return;
  uploaderRegistered = true;
  extensions.add({ type: ExtensionType.TextureUploaderWebGL, name: UPLOAD_METHOD, ref: PAGE_ARRAY_UPLOADER });
}
