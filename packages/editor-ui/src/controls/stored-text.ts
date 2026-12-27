/** A field that shows a text the map stores and takes the author's typing over it. */
type TextControl = HTMLInputElement | HTMLTextAreaElement;

/** The text each field last showed of the map, as the browser keeps it: only typing differs from it. */
const shownTexts = new WeakMap<TextControl, string>();

/** Put the map's `text` in `field` whatever it holds: after a commit, on Esc, for another thing shown. */
export function writeStored(field: TextControl, text: string): void {
  if (field.value !== text) field.value = text;
  shownTexts.set(field, field.value);
}

/** Whether `field` shows a stored text of the map through these functions. */
export function showsStored(field: TextControl): boolean {
  return shownTexts.has(field);
}

/** Whether the author typed over the text `field` last showed. */
export function typedOver(field: TextControl): boolean {
  const shown = shownTexts.get(field);
  return shown !== undefined && field.value !== shown;
}

/** Let Esc in `field` put back the map's text, which `stored` reads, over the author's typing. With
 *  nothing typed Esc goes on to the shell, and the Esc of an input method only drops its candidate. `after` runs
 *  once the text is back. */
export function takeBackOnEscape(field: TextControl, stored: () => string, after?: () => void): void {
  const control: HTMLElement = field;
  control.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing || field.value === stored()) return;
    event.preventDefault();
    event.stopPropagation();
    writeStored(field, stored());
    after?.();
    field.select();
  });
}

/**
 * Show the map's `text` in `field`, unless the field holds the keyboard and typing not committed yet,
 * which stays the author's: an undo or a redo shows in the field the keyboard is in.
 */
export function showStored(field: TextControl, text: string): void {
  if (document.activeElement !== field || !typedOver(field)) writeStored(field, text);
}
