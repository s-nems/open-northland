import { MAP_SIDE, type SideRefusal, sideRefusal } from '@open-northland/editor/model';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';

const WHOLE = /^\s*-?\d+\s*$/;

/** A side as typed: its number in cells, or why a map cannot have it. */
export type ReadSide = { readonly side: number } | { readonly refused: SideRefusal };

/** The side `typed` names: a whole number the editor takes as a map's side, or why not. */
export function readSide(typed: string): ReadSide {
  const side = WHOLE.test(typed) ? Number(typed) : Number.NaN;
  const refused = sideRefusal(side);
  return refused === null ? { side } : { refused };
}

/** Why a side field refuses `refused`, in the words the field's own line says it with. */
export function sideRefusalText(refused: SideRefusal, words: EditorMessages['terrain']['resize']): string {
  return formatMessage(words.refusals[refused], { least: MAP_SIDE.least, most: MAP_SIDE.most });
}
