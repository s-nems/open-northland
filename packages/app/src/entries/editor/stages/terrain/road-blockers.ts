import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { ThingKind } from '../../view/hex-names.js';

/** What keeps the game from laying a road on a node: the kind of the thing on it, as the hex line
 *  names it, or another obstacle such as the map's edge. */
export type RoadBlocker = ThingKind;

/** The blockers in the order a message names them. */
const ROAD_BLOCKERS: readonly RoadBlocker[] = ['plant', 'deposit', 'building', 'other'];

/** The blockers `counts` holds, each with its count, or with no counts every blocker: one wording for
 *  the note after a stroke and the legend. */
export function roadBlockersText(
  words: EditorMessages['terrain']['road'],
  counts: ReadonlyMap<RoadBlocker, number> | null,
): string {
  return ROAD_BLOCKERS.flatMap((blocker) => {
    if (counts === null) return [words.blockers[blocker]];
    const count = counts.get(blocker) ?? 0;
    return count === 0
      ? []
      : [formatMessage(words.blockerCount, { blocker: words.blockers[blocker], count })];
  }).join(words.blockerJoint);
}
