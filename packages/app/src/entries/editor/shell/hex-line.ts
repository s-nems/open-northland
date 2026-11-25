import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { Tile } from '../../../view/picking.js';
import type { Hex } from '../layers/hexes.js';
import type { HexNames, NamedThing } from '../view/hex-names.js';

/**
 * The hex line after „Pozycja” (UI.md "View layers"): what stands on the hex, or else its ground, then
 * what the hex allows in the legend's words, each after the separator. A thing with an owner names it;
 * a building names the ground it keeps free as beside it.
 */
export function hexLineText(hex: Hex, at: Tile, names: HexNames, words: EditorMessages['shell']): string {
  const { separator } = words.hexLine;
  const thing = hex.taker === null ? null : names.thing(hex.taker);
  const what = thing === null ? groundText(hex, at, names, words) : thingText(hex, thing, names, words);
  const state = words.hexStates[hex.state];
  return what === null ? `${separator}${state}` : `${separator}${what}${separator}${state}`;
}

function thingText(hex: Hex, thing: NamedThing, names: HexNames, words: EditorMessages['shell']): string {
  const { hexLine } = words;
  const owned =
    thing.owner === null
      ? thing.name
      : formatMessage(hexLine.owned, {
          thing: thing.name,
          player: thing.owner,
          colour: names.ownerColour(thing.owner),
        });
  return hex.take === 'holds' && thing.building ? formatMessage(hexLine.beside, { thing: owned }) : owned;
}

function groundText(hex: Hex, at: Tile, names: HexNames, words: EditorMessages['shell']): string | null {
  const ground = names.ground(at.col, at.row);
  if (ground === null) return null;
  return hex.road ? formatMessage(words.hexLine.road, { ground }) : ground;
}
