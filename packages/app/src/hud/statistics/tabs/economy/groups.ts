import type { ContentSet, GoodType } from '@open-northland/data';
import { systems } from '@open-northland/sim';

/** The groups the goods table filters by, in the strip's order. */
export const GOODS_GROUPS = ['food', 'building', 'resources', 'arms', 'other'] as const;
export type GoodsGroup = (typeof GOODS_GROUPS)[number];

export interface GoodsGroups {
  /** The group a good type is listed under; `other` for a type the content does not know. */
  groupOf(goodType: number): GoodsGroup;
  /** Whether a good is eaten, a dish before it leaves its producer included: what the food figure sums. */
  edible(goodType: number): boolean;
  /** The content id of the good whose icon stands for a group; undefined for a group with no good. */
  readonly icons: Readonly<Record<GoodsGroup, string | undefined>>;
}

/**
 * The goods grouped as a player looks for them, read off the content alone:
 * - arms: an equipment class of weapon or armour;
 * - food: what is eaten, and every good some food is made from (wheat, flour, honey, water);
 * - other: the rest of the equipment (tools, boots, draughts, amulets), household goods and vehicles;
 * - building: a good more building types are built of than recipes use (wood, stone, clay, bricks);
 * - resources: what is gathered on the map or used by a recipe (iron, gold, leather, herbs);
 * - other again for whatever remains (coins).
 * Our approximation: the goods tables carry no such grouping, so the rules order the flags they have.
 */
export function goodsGroups(content: ContentSet): GoodsGroups {
  const recipeUses = new Map<number, number>();
  for (const good of content.goods) {
    for (const input of good.productionInputs) {
      recipeUses.set(input.goodType, (recipeUses.get(input.goodType) ?? 0) + 1);
    }
  }
  const buildingUses = new Map<number, number>();
  for (const building of content.buildings) {
    for (const cost of building.construction) {
      buildingUses.set(cost.goodType, (buildingUses.get(cost.goodType) ?? 0) + 1);
    }
  }
  const edible = new Set(
    content.goods
      .filter((good) => systems.isFoodIn(content, systems.edibleGoodFormOf(content, good.typeId)))
      .map((good) => good.typeId),
  );
  const isArms = (good: GoodType): boolean =>
    good.equip?.category === 'weapon' || good.equip?.category === 'armor';
  const isKept = (good: GoodType): boolean =>
    good.equip !== undefined || good.homeQuality !== undefined || good.vehicleHouse !== undefined;

  // Food grows back from the eaten goods through what each is made from.
  const food = new Set(edible);
  const byType = new Map(content.goods.map((good) => [good.typeId, good]));
  const pending = [...edible];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const input of byType.get(next)?.productionInputs ?? []) {
      const good = byType.get(input.goodType);
      if (good === undefined || food.has(good.typeId) || isArms(good) || isKept(good)) continue;
      food.add(good.typeId);
      pending.push(good.typeId);
    }
  }

  const groupOfGood = (good: GoodType): GoodsGroup => {
    if (isArms(good)) return 'arms';
    if (food.has(good.typeId)) return 'food';
    if (isKept(good)) return 'other';
    const recipes = recipeUses.get(good.typeId) ?? 0;
    if ((buildingUses.get(good.typeId) ?? 0) > recipes) return 'building';
    const gathered = good.classification.producedOnMap || good.gathering !== undefined;
    return gathered || recipes > 0 ? 'resources' : 'other';
  };
  const groups = new Map(content.goods.map((good) => [good.typeId, groupOfGood(good)]));

  /** A group's icon: of the goods that stand for it (the eaten ones for food, the weapons for arms, the
   *  lasting bonus gear for other), the one most recipes and building costs name, the lowest type on a
   *  tie. Arms first take the weapon of the shortest reach: a blade reads at icon size where a bow is a
   *  thin line. */
  const uses = (good: GoodType): number =>
    (recipeUses.get(good.typeId) ?? 0) + (buildingUses.get(good.typeId) ?? 0);
  const reach = new Map<number, number>();
  for (const weapon of content.weapons) {
    if (weapon.goodType === undefined) continue;
    reach.set(weapon.goodType, Math.max(reach.get(weapon.goodType) ?? 0, weapon.maxRange));
  }
  const reachOf = (good: GoodType): number => reach.get(good.typeId) ?? Number.POSITIVE_INFINITY;
  const standsFor = (good: GoodType, group: GoodsGroup): boolean => {
    if (groups.get(good.typeId) !== group) return false;
    if (group === 'food') return edible.has(good.typeId);
    if (group === 'arms') return good.equip?.category === 'weapon';
    if (group === 'other') return good.equip?.category === 'misc' && !good.equip.wears;
    return true;
  };
  const betterIcon = (good: GoodType, best: GoodType, group: GoodsGroup): boolean => {
    if (group === 'arms' && reachOf(good) !== reachOf(best)) return reachOf(good) < reachOf(best);
    if (uses(good) !== uses(best)) return uses(good) > uses(best);
    return good.typeId < best.typeId;
  };
  const iconOf = (group: GoodsGroup): string | undefined => {
    let best: GoodType | undefined;
    for (const good of content.goods) {
      if (!standsFor(good, group)) continue;
      if (best === undefined || betterIcon(good, best, group)) best = good;
    }
    return best?.id;
  };
  const icons = Object.fromEntries(GOODS_GROUPS.map((group) => [group, iconOf(group)])) as Record<
    GoodsGroup,
    string | undefined
  >;

  return {
    groupOf: (goodType) => groups.get(goodType) ?? 'other',
    edible: (goodType) => edible.has(goodType),
    icons,
  };
}
