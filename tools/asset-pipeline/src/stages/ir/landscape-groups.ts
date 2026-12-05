import type { LandscapeGfx, LandscapeGroup } from '@open-northland/data';

/**
 * The groups with each item's graphic spelled as its `[GfxLandscape]` record spells it, the first record
 * of a name as the game's loader joins. The list names a tenth of its graphics in another case than
 * their records (`"Iron mine 01"`, `"Pine 01"`), so names join ignoring case. An item naming no record
 * (`"noird"` for `njord`) is left out, and a group left without items is.
 */
export function resolveLandscapeGroups(
  groups: readonly LandscapeGroup[],
  landscapeGfx: readonly LandscapeGfx[],
): LandscapeGroup[] {
  const spelled = new Map<string, string>();
  for (const { editName } of landscapeGfx) {
    if (editName !== undefined && !spelled.has(editName.toLowerCase()))
      spelled.set(editName.toLowerCase(), editName);
  }
  return groups.flatMap((group) => {
    const items = group.items.flatMap((item) => {
      const graphic = spelled.get(item.graphic.toLowerCase());
      return graphic === undefined ? [] : [{ ...item, graphic }];
    });
    return items.length === 0 ? [] : [{ ...group, items }];
  });
}
