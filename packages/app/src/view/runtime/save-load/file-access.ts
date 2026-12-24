import { downloadFile } from '@open-northland/client-shell/diag/download';
import { decodeSaveText, isGzipSave, type SaveBytes } from '@open-northland/world/session/save-files/codec';

/** A picked save file: display name, decoded JSON text, and the file's bytes exactly as picked -
 *  what a validated load stages, so the reloaded boot decodes the same artifact the user chose. */
export interface PickedSaveFile {
  readonly name: string;
  readonly contents: string;
  readonly raw: SaveBytes;
}

/** The browser's save delivery: a download whose MIME matches the payload it carries. */
export function browserSaveDownload(fileName: string, bytes: SaveBytes): void {
  downloadFile(fileName, bytes, isGzipSave(bytes) ? 'application/gzip' : 'application/json');
}

/** Decode picked bytes into the file both flows consume; throws on a corrupt gzip envelope. */
export async function pickedSaveOf(name: string, bytes: SaveBytes): Promise<PickedSaveFile> {
  return { name, contents: await decodeSaveText(bytes), raw: bytes };
}

/** Browser file picker for a save or a recording; null when the dialog closes without a choice. A browser
 *  that does not report a dismissed dialog leaves it pending. */
export async function pickGameFile(): Promise<{ readonly name: string; readonly bytes: SaveBytes } | null> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,.jsonl,.gz,application/json,application/gzip';
  input.style.display = 'none';
  document.body.append(input);
  try {
    const file = await new Promise<File | null>((resolve) => {
      input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
      input.addEventListener('cancel', () => resolve(null), { once: true });
      input.click();
    });
    return file === null ? null : { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  } finally {
    input.remove();
  }
}

/** The picked save, decoded; null when the dialog closes without a choice. */
export async function pickSaveFile(): Promise<PickedSaveFile | null> {
  const file = await pickGameFile();
  return file === null ? null : pickedSaveOf(file.name, file.bytes);
}
