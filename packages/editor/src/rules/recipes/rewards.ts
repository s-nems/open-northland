import type { PeopleIndex, Seat } from '@open-northland/data';
import type { ActionLine, AreaId } from '@open-northland/map-format';
import type { Stance } from '../../players/relations.js';
import { NO_GROUP } from '../catalogue.js';
import { shortcutLines } from '../script/shortcuts.js';
import { figureFor, professionFigure, vehicleTribe } from './figures.js';
import type { PlaceChoice, RecipeWriter } from './writer.js';

/** A spawned man takes no behaviour trait and no group, nor does a vehicle, which comes with its
 *  commander as 143 of the corpus's 216 vehicles do. */
const WITH_CAPTAIN = true;

/** What an unlock opens to a seat: a building, a profession or a product. */
export type Unlockable =
  | { readonly kind: 'house'; readonly houseType: string }
  | { readonly kind: 'job'; readonly job: string }
  | { readonly kind: 'good'; readonly good: string };

/** An area revealed, or the whole map. */
export type RevealedArea = PlaceChoice<'area'> | 'wholeMap';

/** What a seat gets for an objective met or a tribute paid: goods into its warehouses, men or a vehicle
 *  with its commander at a point, the unlock of a building, a profession or a product of a tribe, a
 *  revealed area or the whole map, or a new attitude between it and another seat, both ways. */
export type Reward =
  | { readonly kind: 'goods'; readonly good: string; readonly amount: number }
  | {
      readonly kind: 'units';
      readonly tribe: string;
      readonly job: string;
      readonly amount: number;
      readonly point: PlaceChoice<'point'>;
    }
  | {
      readonly kind: 'vehicle';
      readonly tribe: string;
      readonly vehicleType: string;
      readonly point: PlaceChoice<'point'>;
    }
  | { readonly kind: 'unlock'; readonly tribe: string; readonly thing: Unlockable }
  | { readonly kind: 'reveal'; readonly area: RevealedArea }
  | { readonly kind: 'attitude'; readonly other: Seat; readonly stance: Stance };

/** The actions that give `player` `reward`, the places it names made through `writer`; null once the
 *  map ran out of room for a place. An unlock writes the Allow and Enable pair of „odblokuj”, an
 *  attitude the pair of „w obie strony”. `people` names the person of a tribe and a job. */
export function rewardLines(
  writer: RecipeWriter,
  player: Seat,
  reward: Reward,
  people: PeopleIndex,
): readonly ActionLine[] | null {
  switch (reward.kind) {
    case 'goods':
      return [{ kind: 'addGoodsToStock', seat: player, good: reward.good, amount: reward.amount }];
    case 'units': {
      const point = writer.place(reward.point);
      if (point === null) return null;
      const { tribe, job, amount } = reward;
      return [
        {
          kind: 'spawnPeople',
          seat: player,
          figure: figureFor(writer.script(), player, tribe, job, people),
          point,
          into: NO_GROUP,
          behavior: [],
          count: amount,
        },
      ];
    }
    case 'vehicle': {
      const point = writer.place(reward.point);
      if (point === null) return null;
      const { tribe, vehicleType } = reward;
      return [
        {
          kind: 'spawnVehicle',
          seat: player,
          ...vehicleTribe(writer.script(), player, tribe),
          vehicleType,
          point,
          into: NO_GROUP,
          withCaptain: WITH_CAPTAIN,
        },
      ];
    }
    case 'unlock':
      return unlockLines(writer, player, reward.tribe, reward.thing, people);
    case 'reveal': {
      const area = revealedArea(writer, reward.area);
      return area === null ? null : [{ kind: 'revealArea', seat: player, area }];
    }
    case 'attitude':
      if (reward.other === player)
        throw new RangeError(`rules: an attitude names two seats, not ${player} twice`);
      return shortcutLines('bothWays', {
        kind: 'setStance',
        from: player,
        to: reward.other,
        stance: reward.stance,
      });
  }
}

/** The two lines of „odblokuj” for `thing`: the map ban lifted, then the discovery given. */
function unlockLines(
  writer: RecipeWriter,
  player: Seat,
  tribe: string,
  thing: Unlockable,
  people: PeopleIndex,
): readonly ActionLine[] {
  switch (thing.kind) {
    case 'house':
      return shortcutLines('unlockHouse', {
        kind: 'allowHouseType',
        seat: player,
        tribe,
        houseType: thing.houseType,
      });
    case 'job':
      return shortcutLines('unlockJob', {
        kind: 'allowProfession',
        seat: player,
        figure: professionFigure(figureFor(writer.script(), player, tribe, thing.job, people)),
      });
    case 'good':
      return shortcutLines('unlockGood', { kind: 'allowGood', seat: player, tribe, good: thing.good });
  }
}

/** The area a reveal names, made through `writer`, or the whole map; null once the map ran out of room. */
export function revealedArea(writer: RecipeWriter, area: RevealedArea): AreaId | 'wholeMap' | null {
  return area === 'wholeMap' ? area : writer.place(area);
}
