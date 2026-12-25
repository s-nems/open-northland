import type { WorldTribes } from '@open-northland/content/catalog/civilizations';
import { playedJobLookup } from '@open-northland/content/ir/played-jobs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import type { GoodRef } from '@open-northland/content/settler-gfx/index';
import {
  type GrowingSpriteSheet,
  resolveGrowingSpriteSheet,
  type WorldLooks,
} from '@open-northland/content/sprite-sheet/index';
import { diag } from '@open-northland/platform/log';
import type { RememberedMarkers } from '@open-northland/render';
import { entitiesWith, entityById, type SimEvent, type WorldSnapshot } from '@open-northland/sim';
import { houseOf } from '@open-northland/world/game/snapshot/index';
import type { PresentationPack } from '../../presentation-pack.js';

/**
 * The sheet a world draws its people, buildings, animals and vehicles with, kept open to the peoples and
 * building looks it gains while it draws: the presentation pack's, which draws its own art and takes
 * none, else the original art of the tribes and looks the world fields. `characterTribes` need settler
 * looks only. A pack's sheet that folds no settler into the job he is played as folds him through the
 * content's.
 */
export async function loadWorldSpriteSheet(
  pack: PresentationPack | null,
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  params: URLSearchParams,
  tribes?: WorldTribes,
  looks?: WorldLooks,
  characterTribes?: readonly number[],
): Promise<GrowingSpriteSheet> {
  if (pack === null) return resolveGrowingSpriteSheet(goods, tribes, characterTribes, looks, ir);
  const art = await pack.spriteSheet(ir, goods, params);
  const sheet = { ...art, playedJobOf: art.playedJobOf ?? playedJobLookup(ir) };
  return { sheet, grow: async () => {}, growLooks: async () => false };
}

/** The looks the buildings of `snapshot` stand as: a walk over the buildings, for a world opened once. */
export function standingLooks(snapshot: WorldSnapshot): Set<number> {
  const looks = new Set<number>();
  for (const entity of entitiesWith(snapshot, 'Building')) {
    const look = houseOf(entity)?.look;
    if (look !== undefined) looks.add(look);
  }
  return looks;
}

/** The looks the houses of a restored fog memory stand as: a razed wonder stands nowhere the boot looks,
 *  so its remembered ghost would draw the default house. */
export function rememberedLooks(memory: RememberedMarkers): Set<number> {
  const looks = new Set<number>();
  for (const ghost of memory.markers([])) {
    if (ghost.kind === 'building' && ghost.look !== undefined) looks.add(ghost.look);
  }
  return looks;
}

/** Load the art of `looks` into `sheet`, then tell the renderer it may draw them; a failed load is
 *  reported and the houses keep the default body. */
export function showLooks(sheet: GrowingSpriteSheet, looks: Iterable<number>, grew: () => void): void {
  sheet.growLooks(looks).then(
    (bound) => {
      if (bound) grew();
    },
    (error: unknown) => diag.warn('content', `building art did not load (${String(error)})`),
  );
}

/**
 * The events handler that loads the art of each look a house takes while the world runs, which the
 * world's boot did not load: a wonder a seat starts, an upgrade into a look of another set. A placement
 * or upgrade reads the house's look off `snapshot`; a look already drawn costs a set lookup.
 */
export function bindLookGrowth(
  sheet: GrowingSpriteSheet,
  snapshot: () => WorldSnapshot,
  grew: () => void,
): (events: readonly SimEvent[]) => void {
  return (events) => {
    let snap: WorldSnapshot | undefined;
    const looks: number[] = [];
    for (const event of events) {
      if (event.kind !== 'buildingPlaced' && event.kind !== 'buildingUpgraded') continue;
      snap ??= snapshot();
      const building = entityById(snap, event.entity);
      const look = building === undefined ? undefined : houseOf(building)?.look;
      if (look !== undefined) looks.push(look);
    }
    if (looks.length > 0) showLooks(sheet, looks, grew);
  };
}
