// Globals of Node 16 on and of every browser, which this package's ES2022 lib leaves undeclared.
declare function atob(data: string): string;
declare function btoa(data: string): string;

/** Bytes per `btoa` call where the platform has no `toBase64`: a multiple of three, so each chunk
 *  encodes on its own without padding, and well under the argument limit of `String.fromCharCode`. */
const BASE64_CHUNK_BYTES = 32_766;

/** The platform's own base64 pair, where it has one (Chrome 140, Node 26); it is a hundred times faster. */
interface NativeBase64 {
  toBase64?: () => string;
}
interface NativeFromBase64 {
  fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const native = (bytes as NativeBase64).toBase64;
  if (typeof native === 'function') return native.call(bytes);
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES) {
    parts.push(
      btoa(Reflect.apply(String.fromCharCode, null, bytes.subarray(offset, offset + BASE64_CHUNK_BYTES))),
    );
  }
  return parts.join('');
}

export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const native = (Uint8Array as NativeFromBase64).fromBase64;
  if (typeof native === 'function') return native(text);
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
