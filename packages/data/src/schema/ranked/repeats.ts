/** What games against the same person within `RANKED_REPEAT_WINDOW_MS` count for, in order; the last stays. */
const REPEAT_WEIGHTS = [1, 1, 0.5] as const;
const LATER_REPEAT_WEIGHT = 0.25;
export const RANKED_REPEAT_WINDOW_MS = 7 * 86_400_000;

/** What a game counts for after `earlier` ones against the same person in the window before it. */
export function rankedRepeatWeight(earlier: number): number {
  return REPEAT_WEIGHTS[earlier] ?? LATER_REPEAT_WEIGHT;
}
