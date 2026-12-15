import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** The algorithm of every JSON fingerprint, as Web Crypto names it. */
const DIGEST = 'SHA-256';

/** The part of Web Crypto a fingerprint reads, which a package without the DOM's types declares. */
interface NativeDigest {
  digest(algorithm: string, data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>;
}

/** Object keys are unordered; array order remains part of the identity. */
export function jsonFingerprint(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(value))));
}

/** {@link jsonFingerprint} through the platform's native digest, an order of magnitude faster on a
 *  large value; a context without Web Crypto, such as a page served over plain HTTP, hashes in JS. */
export async function jsonFingerprintAsync(value: unknown): Promise<string> {
  const bytes = utf8ToBytes(canonicalJson(value));
  const subtle = (globalThis as { readonly crypto?: { readonly subtle?: NativeDigest } }).crypto?.subtle;
  if (subtle === undefined) return bytesToHex(sha256(bytes));
  return bytesToHex(new Uint8Array(await subtle.digest(DIGEST, bytes)));
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${Array.from(value, (entry: unknown) => canonicalJson(entry)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new Error('A fingerprint requires finite, plain JSON data');
}
