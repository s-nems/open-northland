import { NO_TINT, type RoughnessException } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { Tile } from '../../../../view/picking.js';
import type { Hex } from '../../layers/hexes.js';
import { tintName } from '../../stages/terrain/tint-palette.js';
import type { HexNames, NamedThing } from '../../view/hex-names.js';

/** The tint of a hex's cell: its entry, and its colour once the game's table is read. */
export interface CellTint {
  readonly entry: number;
  readonly colour: number | null;
}

/** The hex line's two parts, each after its separator: what the hex holds, and what it allows. */
export interface HexLine {
  readonly what: string;
  /** Read from the editor world, so it lags the map while the world is built again. */
  readonly state: string;
}

/**
 * The hex line after „Pozycja”: what stands on the hex, or else its ground, and
 * the tint of its cell where it has one, named as the palette names it once the table is read, then what
 * the hex allows in the legend's words and, where the map sets its walking pace apart from its ground's,
 * which way, each after the separator. A thing with an owner names it; a hex a thing keeps free lies
 * beside it.
 */
export function hexLineText(
  hex: Hex,
  at: Tile,
  names: HexNames,
  words: EditorMessages,
  tint: CellTint,
  rough: RoughnessException | null,
): HexLine {
  const { shell } = words;
  const { separator } = shell.hexLine;
  const thing = hex.taker === null ? null : names.thing(hex.taker);
  const named = thing === null ? groundText(hex, at, names, shell) : thingText(hex, thing, names, shell);
  const tinted =
    tint.entry === NO_TINT
      ? null
      : tint.colour === null
        ? formatMessage(shell.hexLine.tint, { entry: tint.entry })
        : tintName(words.terrain.tint, tint.colour, tint.entry);
  const what = [named, tinted].filter((part) => part !== null).join(shell.hexLine.joint);
  return {
    what: what === '' ? '' : `${separator}${what}`,
    state: `${separator}${shell.hexStates[hex.state]}${rough === null ? '' : `${separator}${shell.hexLine.rough[rough]}`}`,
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
