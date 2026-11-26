import { NO_TINT } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { Tile } from '../../../view/picking.js';
import type { Hex } from '../layers/hexes.js';
import type { HexNames, NamedThing } from '../view/hex-names.js';

/** The hex line's two parts, each after its separator: what the hex holds, and what it allows. */
export interface HexLine {
  readonly what: string;
  /** Read from the editor world, so it lags the map while the world is built again. */
  readonly state: string;
}

/**
 * The hex line after „Pozycja” (UI.md "View layers"): what stands on the hex, or else its ground, and
 * the tint of its cell where it has one, then what the hex allows in the legend's words, each after the
 * separator. A thing with an owner names it; a hex a thing keeps free lies beside it.
 */
export function hexLineText(
  hex: Hex,
  at: Tile,
  names: HexNames,
  words: EditorMessages['shell'],
  tint: number,
): HexLine {
  const { separator } = words.hexLine;
  const thing = hex.taker === null ? null : names.thing(hex.taker);
  const named = thing === null ? groundText(hex, at, names, words) : thingText(hex, thing, names, words);
  const tinted = tint === NO_TINT ? null : formatMessage(words.hexLine.tint, { entry: tint });
  const what = [named, tinted].filter((part) => part !== null).join(words.hexLine.joint);
  return {
    what: what === '' ? '' : `${separator}${what}`,
    state: `${separator}${words.hexStates[hex.state]}`,
  };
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
  return hex.take === 'keeps' ? formatMessage(hexLine.beside, { thing: owned }) : owned;
}

function groundText(hex: Hex, at: Tile, names: HexNames, words: EditorMessages['shell']): string | null {
  const ground = names.ground(at.col, at.row);
  if (ground === null) return null;
  return hex.road ? formatMessage(words.hexLine.road, { ground }) : ground;
}
