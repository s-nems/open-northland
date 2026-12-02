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

/**
 * Show the map's `text` in `field`, unless the field holds the keyboard and typing not committed yet,
 * which stays the author's: an undo or a redo shows in the field the keyboard is in.
 */
export function showStored(field: TextControl, text: string): void {
  if (document.activeElement !== field || !typedOver(field)) writeStored(field, text);
}
