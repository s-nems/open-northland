import type { ContentSet, TribeType } from '@open-northland/data';
import { contentIndex } from '../../../core/content-index.js';

/** The playable (controllable) tribes: the civilizations, by each tribe's `kind`. Sorted ascending by
 *  `typeId` so enumeration order is stable regardless of declaration order. */
export function playableTribes(content: ContentSet): TribeType[] {
  return content.tribes.filter(isCivilization).sort((a, b) => a.typeId - b.typeId);
}

/** Whether `tribeType` is a playable civilization - the membership half of {@link playableTribes}, without
 *  materializing the sorted list. An unknown `tribeType` is not playable. */
export function isPlayableTribe(content: ContentSet, tribeType: number): boolean {
  const tribe = contentIndex(content).tribes.get(tribeType);
  return tribe !== undefined && isCivilization(tribe);
}

/**
 * Whether `tribeType` has a `[tribetype]` record of a tribe that is no civilization, so no building can
 * employ it and it reaches no rung of the trade ladder: a monster tribe or wildlife. A caller that means
 * only the monsters pairs it with the `Person` marker.
 *
 * Not `!isPlayableTribe`: a tribe id with no record at all declares nothing either way, and answering
 * "declares no trades" for it would silently reclassify a settler the content never described.
 */
export function declaresNoTrades(content: ContentSet, tribeType: number): boolean {
  const tribe = contentIndex(content).tribes.get(tribeType);
  return tribe !== undefined && !isCivilization(tribe);
}

const isCivilization = (tribe: TribeType): boolean => tribe.kind === 'civilization';
