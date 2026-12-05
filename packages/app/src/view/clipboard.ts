/** How long a button shows its check after a copy or a paste went through. */
export const CLIPBOARD_DONE_SHOWN_MS = 1600;

/** The clipboard, where the page may reach it. */
const clipboardOf = (): Clipboard | undefined => navigator.clipboard as Clipboard | undefined;

/** Writes `text` to the clipboard; false where the page cannot reach it. */
export async function writeClipboard(text: string): Promise<boolean> {
  const clipboard = clipboardOf();
  if (clipboard?.writeText === undefined) return false;
  return clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

/** The clipboard's text; null where the page cannot reach it. */
export async function readClipboard(): Promise<string | null> {
  const clipboard = clipboardOf();
  if (clipboard?.readText === undefined) return null;
  return clipboard.readText().then(
    (text) => text,
    () => null,
  );
}
