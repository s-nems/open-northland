import { MAX_LIST_ENTRIES } from '@open-northland/data/map-format';
import { type LiftTally, withinCap } from './report.js';

/**
 * The tokens of a line kept as written, cut to the tokens a kept line holds. No reader of the game
 * reads a line that far, so the cut changes nothing in play; it is counted and warned of.
 */
export function cutTokens(values: readonly string[], tally: LiftTally): string[] {
  if (values.length > MAX_LIST_ENTRIES) tally.dropped('unreadTokensCut');
  return values.slice(0, MAX_LIST_ENTRIES);
}

/**
 * One `unparsed` list: the rows the game reads, all of them, then the lines nothing reads while the
 * list has room. A surplus unread line is dropped, counted and warned of, since a map with it plays
 * today; rows the game reads past the cap refuse the map (`what` names the list).
 */
export function keptLines<Line>(
  read: readonly Line[],
  unread: readonly Line[],
  tally: LiftTally,
  what: string,
): Line[] {
  withinCap(read.length, MAX_LIST_ENTRIES, what);
  const room = MAX_LIST_ENTRIES - read.length;
  tally.dropped('unreadLinePastCap', unread.length - room);
  return [...read, ...unread.slice(0, room)];
}
