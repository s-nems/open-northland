/** A download reads its address after the click returns: Firefox aborts one whose object URL is revoked
 *  before it starts. */
const REVOKE_DELAY_MS = 60_000;

export function downloadFile(filename: string, body: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export function downloadJsonFile(filename: string, body: string): void {
  downloadFile(filename, body, 'application/json');
}
