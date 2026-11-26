import { base64ToBytes, bytesToBase64 } from '@open-northland/data';
import { parseSaveGame, type SaveGame, serializeSaveGame } from '@open-northland/sim';

/** A decoded-map snapshot is about 20 MB of JSON; a peer's gzip may inflate to three times that and
 *  no further, since every member decodes what any member sends. */
const MAX_DECODED_SNAPSHOT_BYTES = 64 * 1024 * 1024;
/** The gzip trailer's last four bytes carry the uncompressed size modulo 2^32 (RFC 1952 ISIZE). */
const GZIP_TRAILER_BYTES = 8;
const ISIZE_OFFSET_FROM_END = 4;

export async function encodeSnapshot(save: SaveGame): Promise<string> {
  // Serialized before the first await, so ticks that run during the compression cannot reach in.
  const text = serializeSaveGame(save);
  return bytesToBase64(await gzipText(text));
}

export async function decodeSnapshot(
  bytes: string,
  maxDecodedBytes = MAX_DECODED_SNAPSHOT_BYTES,
): Promise<SaveGame> {
  return parseSaveGame(JSON.parse(await inflateText(base64ToBytes(bytes), maxDecodedBytes, 'snapshot')));
}

/** The UTF-8 text of a peer's gzip stream, refused past `maxDecodedBytes` before and while inflating;
 *  `what` names the payload in the refusal. */
export async function inflateText(
  compressed: Uint8Array<ArrayBuffer>,
  maxDecodedBytes: number,
  what: string,
): Promise<string> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  await inflate(compressed, maxDecodedBytes, what, (chunk) =>
    chunks.push(decoder.decode(chunk, { stream: true })),
  );
  chunks.push(decoder.decode());
  return chunks.join('');
}

/** The bytes of a peer's gzip stream, refused as `inflateText` refuses its text. */
export async function inflateBytes(
  compressed: Uint8Array<ArrayBuffer>,
  maxDecodedBytes: number,
  what: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  const total = await inflate(compressed, maxDecodedBytes, what, (chunk) => chunks.push(chunk));
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Hands `take` each inflated chunk of `compressed` and answers their bytes together, refused past
 *  `maxDecodedBytes` before any allocation when the trailer says so, and while inflating whatever the
 *  trailer says. */
async function inflate(
  compressed: Uint8Array<ArrayBuffer>,
  maxDecodedBytes: number,
  what: string,
  take: (chunk: Uint8Array) => void,
): Promise<number> {
  if (declaredInflatedSize(compressed) > maxDecodedBytes)
    throw new Error(`${what} inflates past ${maxDecodedBytes} bytes`);
  const reader = streamOf(compressed).pipeThrough(new DecompressionStream('gzip')).getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return total;
      total += value.byteLength;
      if (total > maxDecodedBytes) throw new Error(`${what} inflates past ${maxDecodedBytes} bytes`);
      take(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** The size the gzip trailer declares; a lie is still caught while inflating, this only refuses the
 *  honest oversize before any allocation. */
function declaredInflatedSize(compressed: Uint8Array): number {
  if (compressed.length < GZIP_TRAILER_BYTES) return 0;
  const view = new DataView(compressed.buffer, compressed.byteOffset, compressed.byteLength);
  return view.getUint32(compressed.length - ISIZE_OFFSET_FROM_END, true);
}

/** A body's stream rather than a `Blob`'s: a blob would copy the whole text once more first. */
function streamOf(body: string | Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> {
  const stream = new Response(body).body;
  if (stream === null) throw new Error('a response body must stream');
  return stream;
}

export async function gzipText(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const compressed = streamOf(text).pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

/** The gzip of `parts` one after another, streamed as they are, so none is copied into one buffer. */
export async function gzipParts(parts: readonly Uint8Array<ArrayBuffer>[]): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new ReadableStream<BufferSource>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
  const compressed = stream.pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}
