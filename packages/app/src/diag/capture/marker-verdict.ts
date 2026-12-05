import type { SessionMarker } from './session-marker.js';

/** How often a page rewrites its marker. */
export const MARKER_BEAT_MS = 5000;

/** A marker rewritten this recently may be another tab's, still running: three beats. */
export const MARKER_STALE_MS = 3 * MARKER_BEAT_MS;

/** What this page knows of the page it replaced in the same tab. */
export interface PreviousPage {
  readonly id: string;
  /** The browser discarded it to save memory (`document.wasDiscarded`); no crash. */
  readonly discarded: boolean;
}

export interface MarkerFacts {
  readonly nowMs: number;
  /** The page this one reloaded, or null after a navigation from elsewhere. */
  readonly previous: PreviousPage | null;
  /** Epoch milliseconds of each fault the desktop shell recorded. */
  readonly desktopFaults: readonly { readonly id: string; readonly atMs: number }[];
  /** The freeze record the marker's page left, if it left one; `seenAt` is when it was last seen frozen. */
  readonly freeze: { readonly id: string; readonly seenAt: number } | null;
}

export type MarkerVerdict =
  /** Another tab, still beating: left alone. */
  | { readonly kind: 'live' }
  /** Ended without a fault or a freeze on record: removed unreported. */
  | { readonly kind: 'quiet' }
  /** The shell saw that page hang or its renderer go: one report of its faults carries the marker's
   *  log, oldest first. */
  | { readonly kind: 'desktop'; readonly faultIds: readonly string[] }
  /** The page froze and never came back. */
  | { readonly kind: 'freeze'; readonly freezeId: string };

/**
 * What a marker left by another page means. The shell's own record of a crash wins over the
 * watchdog's freeze record. A page that left neither is not reported: from the marker alone a crash,
 * a close that skipped `pagehide` and a killed process look the same.
 */
export function judgeMarker(marker: SessionMarker, facts: MarkerFacts): MarkerVerdict {
  const reloaded = facts.previous?.id === marker.id;
  if (reloaded && facts.previous?.discarded === true) return { kind: 'quiet' };
  // Before the age: the shell reloads a crashed page at once, so its marker is still fresh. A frozen
  // page stops beating, and the shell calls it hung only after Chromium's hang timeout of about 15 s:
  // its record of the hang counts up to the last moment the watchdog saw the page frozen.
  const lastAliveMs = Math.max(marker.beatAt, facts.freeze?.seenAt ?? marker.beatAt) + MARKER_STALE_MS;
  const faultIds = facts.desktopFaults
    .filter(({ atMs }) => atMs >= marker.startedAt && atMs <= lastAliveMs)
    .map((fault) => fault.id);
  if (faultIds.length > 0) return { kind: 'desktop', faultIds };
  if (!reloaded && facts.nowMs - marker.beatAt <= MARKER_STALE_MS) return { kind: 'live' };
  if (facts.freeze !== null) return { kind: 'freeze', freezeId: facts.freeze.id };
  return { kind: 'quiet' };
}
