import { LocalImportError } from './client.js';

/** The bytes of a picked file; one the browser can no longer read is refused as the import's worker
 *  refuses it. */
export async function pickedBytes(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    throw new LocalImportError('read-failed', error instanceof Error ? error.message : String(error));
  }
}
