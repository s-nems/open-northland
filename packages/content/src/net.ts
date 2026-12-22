import { diag } from '@open-northland/platform/log';
import { loadAtlasSource, type TextureSource } from '@open-northland/render';
import { type ContentFetch, contentFetch } from './url.js';

/**
 * The fetch idioms this folder's optional-`content/` loaders share, kept in one place so the
 * degrade-gracefully policy cannot drift per file: content that is absent or unreadable resolves to
 * `null`/`undefined` instead of throwing, since a checkout without `content/` must still boot. Absence is
 * expected and is not diagnosed.
 */

/**
 * Fetch and parse a JSON document by its content path, or `null` when it is absent or unreadable.
 * `fetchImpl` is injectable so a headless caller can drive the same degrade policy over its own transport.
 */
export async function fetchJsonOrNull<T>(
  path: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<T | null> {
  try {
    const res = await fetchImpl(path);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * `load`, run once for the page: every caller shares its first result. A null, which is absent content or
 * a fetch that failed just then, is not kept, so the next caller asks again.
 */
export function onceServed<T>(load: () => Promise<T | null>): () => Promise<T | null> {
  let kept: Promise<T | null> | null = null;
  return () => {
    kept ??= load().then((value) => {
      if (value === null) kept = null;
      return value;
    });
    return kept;
  };
}

/**
 * Load a texture by its URL (a bundled asset's, or `contentUrl` of a content path) if the server has
 * it, else `undefined` so the caller degrades. Never rejects: `undefined` is the only failure signal
 * its callers read. Only a failed load pays for a HEAD probe, which tells expected absence (quiet)
 * from a broken file or transport (warned).
 */
export async function loadTextureIfPresent(url: string): Promise<TextureSource | undefined> {
  try {
    return await loadAtlasSource(url, 'nearest');
  } catch (err) {
    if (!(await isServed(url))) return undefined;
    diag.warn('content', `net: optional texture ${url} failed to load; its caller falls back`, err);
    return undefined;
  }
}

/** False only when the server answers that `url` is absent; an unreachable server counts as served. */
async function isServed(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { method: 'HEAD' })).ok;
  } catch {
    return true;
  }
}

/**
 * Fetch a content PNG by its content path and read it back CPU-side as pixels. `null` when the image is
 * absent or unreadable or no 2D context can be had, so callers degrade.
 */
export async function fetchImageData(path: string): Promise<ImageData | null> {
  try {
    const res = await contentFetch(path);
    if (!res.ok) return null;
    return await readImageData(await res.blob());
  } catch {
    return null;
  }
}

/** An image's pixels read back CPU-side through a 2D canvas (browser-only); rejects when the image
 *  cannot be decoded or no 2D context can be had. */
export async function readImageData(image: Blob, options?: ImageBitmapOptions): Promise<ImageData> {
  const bitmap = await createImageBitmap(image, options);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    // A CPU-backed canvas: the default GPU one makes every `getImageData` a synchronous GPU readback.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx === null) throw new Error('no 2d context to read an image back');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * The bytes of `response`'s body, or null once they pass `cap`: a declared length past it is refused
 * unread, and the read stops at the first chunk past it. A response without a body holds no bytes.
 * `onChunk` hears every chunk that arrived.
 */
export async function readBodyCapped(
  response: Response,
  cap: number,
  onChunk?: () => void,
): Promise<Uint8Array | null> {
  if (Number(response.headers.get('content-length')) > cap) return null;
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk?.();
      total += value.byteLength;
      if (total > cap) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
