/** Page-clock times (`performance.now()`) of the work an edit settles through, kept for the debug
 *  handle: one record per world built and per check answered, the newest `KEPT` of them. */
export type SettleTiming = WorldBuildTiming | CheckTiming;

export interface WorldBuildTiming {
  readonly kind: 'world';
  /** When the documents were first asked for since the request before. */
  readonly askedAt: number;
  /** Page ms reading the documents: the script lowered and the terrain's changes taken. */
  readonly readMs: number;
  /** Page ms posting the request, its copy included, which ends at `postedAt`. */
  readonly postMs: number;
  readonly postedAt: number;
  /** Worker ms building the world. */
  readonly buildMs: number;
  /** When the world's message reached the page, and the page's ms reading it. */
  readonly receivedAt: number;
  readonly receiveMs: number;
  /** Page ms handing the world to the view; a world that waits for art is drawn later. */
  readonly showMs: number;
}

export interface CheckTiming {
  readonly kind: 'check';
  readonly askedAt: number;
  /** Page ms gathering the changes and posting them, the whole map when the worker starts anew. */
  readonly postMs: number;
  /** Whether the check started its worker, which reads the whole map first. */
  readonly opened: boolean;
  readonly answeredAt: number;
}

const KEPT = 32;
const kept: SettleTiming[] = [];

export function recordSettleTiming(timing: SettleTiming): void {
  kept.push(timing);
  if (kept.length > KEPT) kept.shift();
}

/** The newest records, oldest first. */
export function settleTimings(): readonly SettleTiming[] {
  return [...kept];
}
