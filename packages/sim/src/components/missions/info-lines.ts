import { type INFO_COUNT_ENEMIES, MISSION_INFO_LINES } from '@open-northland/data';
import type { DeepReadonly, World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import { isValidPlayer, MAX_PLAYERS } from '../players/ownership.js';

/** The player argument that writes every player's line at once; the corpus writes both spellings. */
const BROADCAST_PLAYERS = [20, -1];

/** How a line's `%d` is filled: a plain string prints a zero, the counting kinds a live tally within
 *  `range` of `point`, a counter line the script counter `target` names, and every kind prints the
 *  line's `extra` into a second `%d`. A countdown line prints zeros there and the time left until tick
 *  `target` at its `%t`. */
export type InfoLineKind =
  | 'text'
  | 'goods'
  | 'houses'
  | 'humans'
  | 'soldiers'
  | 'animals'
  | 'counter'
  | 'countdown';

/** What a counting line tallies at rest: the units of the player who reads it, as the original counts. */
export const INFO_COUNT_OWN = 'own';

/** Whose units a counting line tallies: its reader's own, one player's, or those of every player at
 *  enemy stance with its reader. */
export type InfoLineCounted = typeof INFO_COUNT_OWN | typeof INFO_COUNT_ENEMIES | number;

export interface InfoLine {
  kind: InfoLineKind;
  /** The text's id in the map's own string table. */
  stringId: number;
  /** The good, house type or animal tribe the counting kinds tally, the counter a counter line prints,
   *  the tick a countdown reaches zero on; 0 for the rest. */
  target: number;
  point: HalfCellNode;
  range: number;
  extra: number;
  /** Whose units a counting kind tallies; the reader's own for the rest. */
  counted: InfoLineCounted;
}

/** Keyed by {@link infoLineKey}; only a line some `Info*` result set is present. */
const infoLines = defineWorldSingleton<{ lines: Map<number, InfoLine> }>('InfoLines', 'players', () => ({
  lines: new Map(),
}));

export function isInfoLineIndex(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < MISSION_INFO_LINES;
}

function infoLineKey(player: number, index: number): number {
  return player * MISSION_INFO_LINES + index;
}

/** The players a script's `player` argument addresses: one, or all of them for a broadcast. */
export function infoLinePlayers(player: number): number[] {
  if (BROADCAST_PLAYERS.includes(player)) return Array.from({ length: MAX_PLAYERS }, (_, p) => p);
  return isValidPlayer(player) ? [player] : [];
}

export function setInfoLine(world: World, player: number, index: number, line: InfoLine): void {
  infoLines.write(world, (table) => {
    table.lines.set(infoLineKey(player, index), { ...line, point: { ...line.point } });
  });
}

export function clearInfoLine(world: World, player: number, index: number): void {
  const key = infoLineKey(player, index);
  if (!infoLines.read(world).lines.has(key)) return;
  infoLines.write(world, (table) => {
    table.lines.delete(key);
  });
}

/** The kinds whose printed value is the same whoever reads them. */
const SEATLESS_KINDS: ReadonlySet<InfoLineKind> = new Set(['text', 'counter', 'countdown']);

function sameLine(a: DeepReadonly<InfoLine>, b: DeepReadonly<InfoLine>): boolean {
  return a.kind === b.kind && a.stringId === b.stringId && a.target === b.target && a.extra === b.extra;
}

/** The lines a viewer of no seat reads, ascending by line index: those every player holds alike, as a
 *  broadcast sets them, of a kind that counts nothing of one player's. */
export function sharedInfoLinesOf(world: World): { index: number; line: DeepReadonly<InfoLine> }[] {
  const table = infoLines.read(world).lines;
  return infoLinesOf(world, 0).filter(
    ({ index, line }) =>
      SEATLESS_KINDS.has(line.kind) &&
      Array.from({ length: MAX_PLAYERS }, (_, p) => table.get(infoLineKey(p, index))).every(
        (other) => other !== undefined && sameLine(other, line),
      ),
  );
}

/** The lines set for `player`, ascending by line index. */
export function infoLinesOf(world: World, player: number): { index: number; line: DeepReadonly<InfoLine> }[] {
  const out: { index: number; line: DeepReadonly<InfoLine> }[] = [];
  const table = infoLines.read(world).lines;
  for (let index = 0; index < MISSION_INFO_LINES; index++) {
    const line = table.get(infoLineKey(player, index));
    if (line !== undefined) out.push({ index, line });
  }
  return out;
}
