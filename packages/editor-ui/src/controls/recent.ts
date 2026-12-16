/** The swatches a palette's „Ostatnie” keeps. An editor design value. */
export const RECENT_SWATCHES = 6;

/** `recent` with `item` put first, the oldest dropped past {@link RECENT_SWATCHES}. */
export function withRecent<Item>(recent: readonly Item[], item: Item): readonly Item[] {
  return [item, ...recent.filter((other) => other !== item)].slice(0, RECENT_SWATCHES);
}
