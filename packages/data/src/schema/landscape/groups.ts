import { z } from 'zod';
import { Provenance } from '../record.js';

/** One `GroupItem "<EditName>" <level> <weight>` line: a graphic the group places, the level it is
 *  placed at, and how often it is drawn against the group's other items. */
export const LandscapeGroupItem = z.strictObject({
  /** The {@link LandscapeGfx.editName} the item names, spelled as the graphic's record spells it. */
  graphic: z.string(),
  level: z.number().int().positive(),
  weight: z.number().int().positive(),
});
export type LandscapeGroupItem = z.infer<typeof LandscapeGroupItem>;

/**
 * One `[rndGfxLandscapes]` record of a map editor's group list, the original's
 * (`Data/edit/randomgroups/random_groups_landscapes_edit_external.cif`) or the community editor's the pack
 * may carry (`rules/editor/landscape-groups.ini`): a named group of landscape
 * graphics an author places as one choice, each placement drawing one item. Items whose graphic the
 * content lacks are left out, and a group without any is.
 */
export const LandscapeGroup = z.strictObject({
  /** `GroupName`, the English name that names it in its list. */
  name: z.string(),
  items: z.array(LandscapeGroupItem).min(1),
  source: Provenance.optional(),
});
export type LandscapeGroup = z.infer<typeof LandscapeGroup>;
