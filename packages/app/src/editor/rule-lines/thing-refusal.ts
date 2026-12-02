import type { ThingRefusal } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../i18n/editor/index.js';

/** Why „Dodaj” makes nothing, in words: `full` for every slot of the kind taken, else the ids' end. */
export function refusalText(
  words: EditorMessages,
  refused: ThingRefusal,
  full = words.shell.noFreeId,
): string {
  return refused === 'noFreeSlot'
    ? full
    : refused === 'listFull'
      ? words.rules.slots.listFull
      : words.shell.noFreeId;
}
