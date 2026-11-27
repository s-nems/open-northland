import type { CopiedObjects } from '@open-northland/editor/objects';

/** The objects „Kopiuj” of the Obiekty stage copied (UI.md "Selection and properties"). */
export interface ObjectClipboard {
  held: CopiedObjects | null;
}

export function createObjectClipboard(): ObjectClipboard {
  return { held: null };
}
