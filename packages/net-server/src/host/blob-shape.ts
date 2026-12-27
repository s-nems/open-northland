import { isAscii } from 'node:buffer';
import { MAX_BLOB_FIELDS_BYTES } from '@open-northland/net-protocol';
import type { RawData } from 'ws';

/** Every value of a JSON text but the first follows one of the first three, and a backslash is an escape.
 *  Base64 has none of them. */
const COSTLY_BYTES = [',', '[', ':', '\\'].map((character) => character.charCodeAt(0));

/** Whether a message past `MAX_CLIENT_MESSAGE_BYTES` may be a blob, told before it is parsed: all but the
 *  fields at its ends is one plain text. As many bytes of small values would hold up every room for
 *  seconds. */
export function readsAsBlob(data: RawData): boolean {
  if (!Buffer.isBuffer(data)) return false;
  const text = data.subarray(MAX_BLOB_FIELDS_BYTES, -MAX_BLOB_FIELDS_BYTES);
  return isAscii(text) && !COSTLY_BYTES.some((byte) => text.includes(byte));
}
