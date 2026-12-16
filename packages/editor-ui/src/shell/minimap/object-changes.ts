import type { MinimapObjectChanges, MinimapObjects } from '@open-northland/render/data';

/** A placement's `[hx, hy, type]`. */
const PLACEMENT_STRIDE = 3;
/** Past every node coordinate of a map, so a node and a type pack into one exact number. */
const NODE_SPAN = 0x10000;

/**
 * What turns the forest and ore of `before` into those of `after`, as the baker takes changes; null when
 * the two name their types apart, which only the whole set can say. The placements alike at either end
 * are skipped, so an edit in one place of a world built anew compares only the stretch it moved.
 */
export function objectChanges(before: MinimapObjects, after: MinimapObjects): MinimapObjectChanges | null {
  const { types } = after;
  if (before.types !== types && before.types.join() !== types.join()) return null;
  const old = before.placements;
  const now = after.placements;
  if (old === now) return { types, changes: new Int32Array() };
  const shorter = Math.min(old.length, now.length);
  let head = 0;
  while (head < shorter && old[head] === now[head]) head++;
  head -= head % PLACEMENT_STRIDE;
  let tail = 0;
  while (tail < shorter - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  tail -= tail % PLACEMENT_STRIDE;

  const typeCount = Math.max(1, types.length);
  const deltas = new Map<number, number>();
  const count = (placements: ArrayLike<number>, delta: number): void => {
    for (let at = head; at < placements.length - tail; at += PLACEMENT_STRIDE) {
      const node = (placements[at + 1] ?? 0) * NODE_SPAN + (placements[at] ?? 0);
      const key = node * typeCount + (placements[at + 2] ?? 0);
      deltas.set(key, (deltas.get(key) ?? 0) + delta);
    }
  };
  count(old, -1);
  count(now, 1);
  const changes: number[] = [];
  for (const [key, delta] of deltas) {
    if (delta === 0) continue;
    const node = Math.floor(key / typeCount);
    changes.push(node % NODE_SPAN, Math.floor(node / NODE_SPAN), key % typeCount, delta);
  }
  return { types, changes: Int32Array.from(changes) };
}
