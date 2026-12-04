import { BUILDING_KIND, type ContentSet } from '@open-northland/data';

/** The content rows that say which looks a world loads. */
export type LookLoadRows = Pick<ContentSet, 'buildingLooks' | 'buildingSets' | 'buildings' | 'tribes'>;

/**
 * The looks whose art a world loads before its first frame: every look of the sets its `tribes` build
 * from and of the sets every nation shares, and the looks of `standing` houses. A wonder's pages are
 * large, so a wonder's look loads only where one stands or `wonders` asks for them all; a wonder a seat
 * starts later loads then.
 */
export function worldLooks(
  content: LookLoadRows,
  tribes: readonly number[],
  standing: Iterable<number>,
  wonders = false,
): Set<number> {
  const sets = new Set<string>();
  for (const tribe of content.tribes) {
    if (tribes.includes(tribe.typeId) && tribe.buildingSet !== undefined) sets.add(tribe.buildingSet);
  }
  for (const set of content.buildingSets) if (set.nation === undefined) sets.add(set.id);
  const wonderTypes = new Set(
    content.buildings.filter((b) => b.kind === BUILDING_KIND.wonder).map((b) => b.typeId),
  );
  const looks = new Set<number>(standing);
  for (const [look, row] of content.buildingLooks.entries()) {
    if (sets.has(row.set) && (wonders || !wonderTypes.has(row.typeId))) looks.add(look);
  }
  return looks;
}
