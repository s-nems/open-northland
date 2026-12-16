import type { SettlerBubble, SettlerBubbleKind } from '@open-northland/render';
import { isIndoorSettler, ONE } from '@open-northland/render/data';
import {
  bucketsReach,
  entityById,
  indexesOf,
  listedWhere,
  type NeedLevels,
  systems,
  type TileBox,
  type WorldSnapshot,
} from '@open-northland/sim';
import {
  childOrderOf,
  isMarrying,
  isSettler,
  ownedByComputerSeat,
  ownerPlayerOf,
  positionOf,
  type SnapshotEntity,
  settlerNeedsOf,
  storedNeedsOf,
} from '@open-northland/world/game/snapshot/index';
import { ownedByAnotherSeat } from '@open-northland/world/game/viewer-seat';

/**
 * Per-settler thought bubbles over `seat`'s own settlers; the whole map (null) shows every seat's.
 * Original behavior (reading, unconfirmed against the running original): a player sees bubbles over its
 * own settlers alone, one each: a pressing need before the attention mark of a settler in `noted`, that
 * before a family state. The bubble thresholds sit far above the eat and sleep thresholds, so a need
 * bubble marks a settler that cannot feed or rest itself rather than one merely due (observed original).
 * A computer seat's settlers float family bubbles alone.
 *
 * A settler only `noted` lists is read while it stands in `box`; no box reads the whole map.
 */
export function computeSettlerBubbles(
  snapshot: WorldSnapshot,
  seat: number | null,
  noted: ReadonlySet<number>,
  box?: TileBox,
): SettlerBubble[] {
  const out: SettlerBubble[] = [];
  const carriers = indexesOf(snapshot).get(BUBBLE_CARRIERS);
  for (const e of carriers) pushBubble(out, snapshot, e, seat, noted);
  for (const id of noted) {
    const e = entityById(snapshot, id);
    if (e === undefined || !isSettler(e) || carriesBubble(e)) continue;
    const pos = positionOf(e, snapshot.tick);
    if (pos === undefined || (box !== undefined && !bucketsReach(box, pos.x / ONE, pos.y / ONE))) continue;
    pushBubble(out, snapshot, e, seat, noted);
  }
  return out;
}

function pushBubble(
  out: SettlerBubble[],
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  seat: number | null,
  noted: ReadonlySet<number>,
): void {
  if (ownedByAnotherSeat(ownerPlayerOf(e), seat)) return;
  if (isIndoorSettler(snapshot, e.components)) return;
  const kind =
    (ownedByComputerSeat(snapshot, e) ? undefined : personalBubbleOf(snapshot, e, noted)) ??
    familyBubbleOf(e);
  if (kind === undefined) return;
  const pos = positionOf(e, snapshot.tick);
  if (pos !== undefined) out.push({ id: e.id, x: pos.x, y: pos.y, kind });
}

function personalBubbleOf(
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  noted: ReadonlySet<number>,
): SettlerBubbleKind | undefined {
  return needBubbleOf(settlerNeedsOf(e, snapshot.tick)) ?? (noted.has(e.id) ? 'attention' : undefined);
}

/** The settlers a need or family bubble would float over, whatever their seat: a small crowd, so the read
 *  scales with it rather than with the population. */
const BUBBLE_CARRIERS = listedWhere((e) => isSettler(e) && carriesBubble(e), 'bubble carriers', {
  values: ['SettlerNeeds', 'ChildOrder'],
  presence: ['Settler', 'Wedding'],
});

/** Whether a need or family state lists settler `e` in {@link BUBBLE_CARRIERS}. The stored bars place it,
 *  as the critical level is a band threshold. */
function carriesBubble(e: SnapshotEntity): boolean {
  return (familyBubbleOf(e) ?? needBubbleOf(storedNeedsOf(e))) !== undefined;
}

function familyBubbleOf(e: SnapshotEntity): SettlerBubbleKind | undefined {
  if (childOrderOf(e) !== undefined) return 'child';
  if (isMarrying(e)) return 'partner';
  return undefined;
}

function needBubbleOf(needs: NeedLevels | undefined): SettlerBubbleKind | undefined {
  if (needs === undefined) return undefined;
  if (needs.hunger >= systems.NEED_CRITICAL_THRESHOLD) return 'hungry';
  if (needs.fatigue >= systems.NEED_CRITICAL_THRESHOLD) return 'sleepy';
  return undefined;
}
