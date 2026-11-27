import type { CopiedObjects } from '@open-northland/editor/objects';

/** The objects „Kopiuj” of the Obiekty stage copied, and the map they were copied on, named as the
 *  author reads its title (UI.md "Selection and properties"). */
export interface ObjectCopy {
  readonly copied: CopiedObjects;
  readonly source: { readonly mapId: string; readonly title: string };
}

/** What the clipboard of the Obiekty stage holds. */
export interface ObjectClipboard {
  held: ObjectCopy | null;
}

export function createObjectClipboard(): ObjectClipboard {
  return { held: null };
}
