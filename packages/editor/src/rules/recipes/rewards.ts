import type { ResultLine, Seat } from '@open-northland/data/map-format';
import { shortcutLines } from '../script/shortcuts.js';
import type { PlaceChoice, RecipeWriter } from './writer.js';

/** A spawned man takes no behaviour trait and no group. */
const NO_TRAITS = 0;
const NO_GROUP = 'untagged';

/** What a seat gets for an objective met or a tribute paid (RULES.md section 5, recipes 4 and 5): goods
 *  into its warehouses, men at a point, the unlock of a building, or a revealed area. */
export type Reward =
  | { readonly kind: 'goods'; readonly good: string; readonly amount: number }
  | {
      readonly kind: 'units';
      readonly tribe: string;
      readonly job: string;
      readonly amount: number;
      readonly point: PlaceChoice<'point'>;
    }
  | { readonly kind: 'unlock'; readonly tribe: string; readonly houseType: string }
  | { readonly kind: 'reveal'; readonly area: PlaceChoice<'area'> };

/** The actions that give `player` `reward`, the places it names made through `writer`; null once the
 *  map ran out of room for a place. An unlock writes the Allow and Enable pair of „odblokuj”. */
export function rewardLines(
  writer: RecipeWriter,
  player: Seat,
  reward: Reward,
): readonly ResultLine[] | null {
  switch (reward.kind) {
    case 'goods':
      return [{ op: 'AddGoodsToAnyStock', player, good: reward.good, amount: reward.amount }];
    case 'units': {
      const point = writer.place(reward.point);
      if (point === null) return null;
      const { tribe, job, amount } = reward;
      return [{ op: 'SetHumanX', player, tribe, job, point, people: NO_GROUP, behaviour: NO_TRAITS, amount }];
    }
    case 'unlock':
      return shortcutLines('unlockHouse', {
        op: 'AllowHouse',
        player,
        tribe: reward.tribe,
        houseType: reward.houseType,
      });
    case 'reveal': {
      const area = writer.place(reward.area);
      return area === null ? null : [{ op: 'ExploreArea', player, area }];
    }
  }
}
