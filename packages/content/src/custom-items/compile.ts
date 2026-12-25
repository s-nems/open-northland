import {
  type ArmorType,
  type BuildingType,
  type ContentSet,
  type CustomItem,
  type CustomItemValues,
  type EquipClass,
  EquipClass as EquipClassSchema,
  type GoodType,
  type TribeType,
  type WeaponType,
} from '@open-northland/data';
import type { ContentIr, GatheringPipelineRow, GfxWalkAtomicRow, IrGoodRow } from '../ir/rows.js';

/** Why a custom item could not be compiled completely. */
export interface CustomItemProblem {
  readonly item: string;
  readonly code:
    | 'unknownBase'
    | 'baseNotEquippable'
    | 'slotMismatch'
    | 'collision'
    | 'invalidValues'
    | 'missingWeapon'
    | 'missingArmor';
  readonly message: string;
}

/** The content with a map's custom items compiled into normal content rows. */
export interface ResolvedCustomItems<Set extends ContentSet | null> {
  readonly ir: ContentIr;
  readonly content: Set;
  readonly problems: readonly CustomItemProblem[];
}

interface StockRow {
  readonly goodType: number;
  readonly capacity: number;
  readonly input?: boolean;
}
interface RecipeRow {
  readonly inputs: readonly { readonly goodType: number; readonly amount: number }[];
  readonly outputs: readonly { readonly goodType: number; readonly amount: number }[];
  readonly ticks?: number;
}
interface BuildingRows {
  readonly stock?: readonly StockRow[];
  readonly produces?: readonly number[];
  readonly recipes?: readonly RecipeRow[];
}
type IrBuilding = NonNullable<ContentIr['buildings']>[number] & BuildingRows;
type IrWeapon = NonNullable<ContentIr['weapons']>[number] & {
  readonly name?: string;
  readonly weight?: number;
  readonly damage?: Readonly<Record<string, number>>;
};
type IrArmor = NonNullable<ContentIr['armor']>[number] & {
  readonly id?: string;
  readonly weight?: number;
  readonly blockingValue?: number;
};
type WeaponLike = IrWeapon | WeaponType;
interface TribeRows {
  readonly id?: string;
  readonly typeId?: number;
  readonly permissions?: {
    readonly job: readonly number[];
    readonly house: readonly number[];
    readonly good?: readonly number[];
  };
  readonly jobEnables?: readonly {
    readonly kind: string;
    readonly jobType: number;
    readonly targetId: number;
  }[];
}
type ContentTribe = TribeType & TribeRows;
type IrTribe = NonNullable<ContentIr['tribes']>[number] & TribeRows;
interface VehicleRows {
  readonly cargoGoods?: readonly number[];
}
type IrVehicle = NonNullable<ContentIr['vehicles']>[number] & VehicleRows;

interface WeaponPlan {
  readonly tribeType: number | undefined;
  readonly typeId: number | undefined;
  readonly jobType: number | undefined;
  readonly id: string | undefined;
  readonly newTypeId: number;
  used: boolean;
}

interface ValidItem {
  readonly item: CustomItem;
  readonly base: string;
  readonly baseTypeId: number;
}

/** The IR good row without the raw catalog `name` of the content good it copies. */
function withoutGoodName(row: IrGoodRow): IrGoodRow {
  const { name: _name, ...rest } = row as IrGoodRow & { readonly name?: string };
  return rest;
}

function applyValues(base: EquipClass, values: CustomItemValues | undefined): EquipClass | string {
  if (values === undefined) return base;
  const {
    weaponDamage: _weaponDamage,
    weaponWeight: _weaponWeight,
    armorBlockingValue: _armorBlockingValue,
    armorWeight: _armorWeight,
    ...overrides
  } = values;
  const fields: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) fields[key] = value;
  }
  const parsed = EquipClassSchema.safeParse(fields);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? 'values do not fit the item';
  return parsed.data;
}

function applyWeaponValues<W extends WeaponLike>(row: W, values: CustomItemValues | undefined): W {
  if (values === undefined) return row;
  let damage = row.damage;
  if (values.weaponDamage !== undefined && values.weaponDamage.length > 0) {
    const next: Record<string, number> = { ...(damage ?? {}) };
    for (const column of values.weaponDamage) next[String(column.armor)] = column.value;
    damage = next;
  }
  const weight = values.weaponWeight ?? row.weight;
  return {
    ...row,
    ...(damage === undefined ? {} : { damage }),
    ...(weight === undefined ? {} : { weight }),
  };
}

function withItemBuildings<B extends BuildingRows>(
  rows: readonly B[],
  baseTypeId: number,
  itemTypeId: number,
): readonly B[] {
  let changed = false;
  const next = rows.map((row) => {
    const stock = row.stock ?? [];
    const produces = row.produces ?? [];
    const recipes = row.recipes ?? [];
    const stockCopies = stock
      .filter((slot) => slot.goodType === baseTypeId)
      .map((slot) => ({ ...slot, goodType: itemTypeId }));
    const produceCount = produces.filter((goodType) => goodType === baseTypeId).length;
    const recipeCopies = recipes
      .filter((recipe) => recipe.outputs.some((output) => output.goodType === baseTypeId))
      .map((recipe) => ({
        ...recipe,
        inputs: recipe.inputs.map((input) => ({ ...input })),
        outputs: recipe.outputs.map((output) =>
          output.goodType === baseTypeId ? { ...output, goodType: itemTypeId } : { ...output },
        ),
      }));
    if (stockCopies.length === 0 && produceCount === 0 && recipeCopies.length === 0) return row;
    changed = true;
    return {
      ...row,
      ...(row.stock !== undefined || stockCopies.length > 0 ? { stock: [...stock, ...stockCopies] } : {}),
      ...(row.produces !== undefined || produceCount > 0
        ? { produces: [...produces, ...Array.from({ length: produceCount }, () => itemTypeId)] }
        : {}),
      ...(row.recipes !== undefined || recipeCopies.length > 0
        ? { recipes: [...recipes, ...recipeCopies] }
        : {}),
    } as B;
  });
  return changed ? next : rows;
}

function stripItemBuildings<B extends BuildingRows>(
  rows: readonly B[],
  customTypeIds: ReadonlySet<number>,
): readonly B[] {
  if (customTypeIds.size === 0) return rows;
  let changed = false;
  const next = rows.map((row) => {
    const stock = row.stock?.filter((slot) => !customTypeIds.has(slot.goodType));
    const produces = row.produces?.filter((goodType) => !customTypeIds.has(goodType));
    const recipes = row.recipes?.filter(
      (recipe) => !recipe.outputs.some((output) => customTypeIds.has(output.goodType)),
    );
    if (
      stock?.length === row.stock?.length &&
      produces?.length === row.produces?.length &&
      recipes?.length === row.recipes?.length
    )
      return row;
    changed = true;
    return {
      ...row,
      ...(row.stock === undefined ? {} : { stock }),
      ...(row.produces === undefined ? {} : { produces }),
      ...(row.recipes === undefined ? {} : { recipes }),
    } as B;
  });
  return changed ? next : rows;
}

/**
 * Adds the custom item to every vehicle's cargo allow-list that takes its base item, so a cart or ship
 * can haul it in trade and transport. Earlier custom item ids leave the lists first, keeping recompiles
 * stable.
 */
function withItemVehicles<V extends VehicleRows>(
  rows: readonly V[],
  pairs: readonly { readonly baseTypeId: number; readonly typeId: number }[],
  customTypeIds: ReadonlySet<number>,
): readonly V[] {
  if (pairs.length === 0 && customTypeIds.size === 0) return rows;
  let changed = false;
  const next = rows.map((row) => {
    const cargoGoods = row.cargoGoods;
    if (cargoGoods === undefined) return row;
    const kept = cargoGoods.filter((id) => !customTypeIds.has(id));
    const added = [...kept];
    for (const pair of pairs) {
      if (!kept.includes(pair.baseTypeId) || added.includes(pair.typeId)) continue;
      added.push(pair.typeId);
    }
    if (added.length === cargoGoods.length && added.every((id, at) => id === cargoGoods[at])) return row;
    changed = true;
    return { ...row, cargoGoods: added };
  });
  return changed ? next : rows;
}

function withItemTribes<T extends TribeRows>(
  rows: readonly T[],
  pairs: readonly { readonly baseTypeId: number; readonly typeId: number }[],
  customTypeIds: ReadonlySet<number>,
): readonly T[] {
  if (pairs.length === 0 && customTypeIds.size === 0) return rows;
  let changed = false;
  const next = rows.map((row) => {
    let permissions = row.permissions;
    let jobEnables = row.jobEnables;
    if (permissions !== undefined && permissions.good !== undefined) {
      const previous = permissions.good;
      const good = previous.filter((id) => !customTypeIds.has(id));
      for (const pair of pairs) if (!good.includes(pair.typeId)) good.push(pair.typeId);
      if (good.length !== previous.length || good.some((id, at) => id !== previous[at])) {
        permissions = { ...permissions, good };
      }
    }
    if (row.jobEnables !== undefined) {
      const kept = row.jobEnables.filter(
        (edge) => !(edge.kind === 'good' && customTypeIds.has(edge.targetId)),
      );
      const added = [...kept];
      for (const pair of pairs) {
        for (const edge of kept) {
          if (edge.kind !== 'good' || edge.targetId !== pair.baseTypeId) continue;
          if (
            added.some(
              (each) =>
                each.kind === edge.kind && each.jobType === edge.jobType && each.targetId === pair.typeId,
            )
          )
            continue;
          added.push({ ...edge, targetId: pair.typeId });
        }
      }
      if (added.length !== row.jobEnables.length || added.some((edge, at) => edge !== row.jobEnables?.[at])) {
        jobEnables = added;
      }
    }
    if (permissions === row.permissions && jobEnables === row.jobEnables) return row;
    changed = true;
    return {
      ...row,
      ...(permissions === undefined ? {} : { permissions }),
      ...(jobEnables === undefined ? {} : { jobEnables }),
    } as T;
  });
  return changed ? next : rows;
}

/**
 * Adds the map's custom items to `ir` and `content` as ordinary content rows: usable goods with the
 * base item's equipment class and values adjusted by the item's overrides, copied production and
 * storage slots, copied weapon and armor rows, world art bindings, permissions and tech unlocks. The
 * base content is not changed. An item with a bad base, a colliding id or number, or values that do
 * not fit its equip class is left out and named in `problems`.
 */
export function resolveCustomItems(
  ir: ContentIr,
  content: ContentSet | null,
  items: readonly CustomItem[] | undefined,
): ResolvedCustomItems<ContentSet | null> {
  if (items === undefined || items.length === 0) return { ir, content, problems: [] };
  const problems: CustomItemProblem[] = [];
  const customIds = new Set(items.map((item) => item.id));
  const customTypeIds = new Set(items.map((item) => item.typeId));
  const rawIrGoods = (ir.goods ?? []) as readonly IrGoodRow[];
  const rawIrWeapons = (ir.weapons ?? []) as readonly IrWeapon[];
  const rawIrArmor = (ir.armor ?? []) as readonly IrArmor[];
  const rawIrBuildings = (ir.buildings ?? []) as readonly IrBuilding[];
  const rawIrTribes = (ir.tribes ?? []) as readonly IrTribe[];
  const rawIrVehicles = (ir.vehicles ?? []) as readonly IrVehicle[];
  const compiledBeforeGood = (good: { id?: string; typeId?: number }): boolean =>
    good.id !== undefined &&
    good.typeId !== undefined &&
    customIds.has(good.id) &&
    customTypeIds.has(good.typeId);
  const baseIrGoods = rawIrGoods.filter((good) => !compiledBeforeGood(good));
  const baseContentGoods = content === null ? [] : content.goods.filter((good) => !compiledBeforeGood(good));
  const baseGoodIds = new Set([
    ...baseIrGoods.flatMap((good) => [good.id]),
    ...baseContentGoods.flatMap((good) => [good.id]),
  ]);
  const baseTypeIds = new Set([
    ...baseIrGoods.flatMap((good) => [good.typeId]),
    ...baseContentGoods.flatMap((good) => [good.typeId]),
  ]);
  const oldCustomTypeIds = new Set([...customTypeIds].filter((id) => !baseTypeIds.has(id)));

  const nextWeaponTypeId = new Map<string, number>();
  const weaponCap = (tribeType: number | undefined): number => {
    const key = String(tribeType ?? '');
    let max = nextWeaponTypeId.get(key) ?? 0;
    for (const row of rawIrWeapons) if (row.tribeType === tribeType) max = Math.max(max, row.typeId ?? 0);
    if (content !== null) {
      for (const row of content.weapons) if (row.tribeType === tribeType) max = Math.max(max, row.typeId);
    }
    nextWeaponTypeId.set(key, max);
    return max;
  };
  const takeWeaponTypeId = (tribeType: number | undefined): number => {
    const key = String(tribeType ?? '');
    const id = weaponCap(tribeType) + 1;
    nextWeaponTypeId.set(key, id);
    return id;
  };

  const newIrGoods: IrGoodRow[] = [];
  const newContentGoods: GoodType[] = [];
  const newIrWeapons: IrWeapon[] = [];
  const newContentWeapons: WeaponType[] = [];
  const newIrArmor: IrArmor[] = [];
  const newContentArmor: ArmorType[] = [];
  const valid: ValidItem[] = [];
  const seenIds = new Set<string>();
  const seenTypeIds = new Set<number>();

  for (const item of items) {
    const baseIr = baseIrGoods.find((good) => good.id === item.base);
    const baseContent = baseContentGoods.find((good) => good.id === item.base);
    if (baseIr === undefined && baseContent === undefined) {
      problems.push({
        item: item.id,
        code: customIds.has(item.base) ? 'unknownBase' : 'unknownBase',
        message: `base item "${item.base}" is not a content item`,
      });
      continue;
    }
    if (baseGoodIds.has(item.id) || baseTypeIds.has(item.typeId)) {
      problems.push({
        item: item.id,
        code: 'collision',
        message: `id "${item.id}" or type id ${item.typeId} is already a content item`,
      });
      continue;
    }
    if (seenIds.has(item.id) || seenTypeIds.has(item.typeId)) {
      problems.push({
        item: item.id,
        code: 'collision',
        message: `id "${item.id}" or type id ${item.typeId} is listed twice`,
      });
      continue;
    }
    const baseEquip = baseContent?.equip ?? baseIr?.equip;
    if (baseEquip === undefined) {
      problems.push({
        item: item.id,
        code: 'baseNotEquippable',
        message: `base item "${item.base}" is not equippable`,
      });
      continue;
    }
    if (baseEquip.category !== item.slot) {
      problems.push({
        item: item.id,
        code: 'slotMismatch',
        message: `base item "${item.base}" fills slot "${baseEquip.category}", not "${item.slot}"`,
      });
      continue;
    }
    const values = item.values;
    if (values !== undefined) {
      if (values.uses !== undefined && baseEquip.wears !== true) {
        problems.push({
          item: item.id,
          code: 'invalidValues',
          message: 'uses need a wearing item',
        });
        continue;
      }
      if (
        (values.weaponDamage !== undefined || values.weaponWeight !== undefined) &&
        item.slot !== 'weapon'
      ) {
        problems.push({
          item: item.id,
          code: 'invalidValues',
          message: 'weapon values need a weapon item',
        });
        continue;
      }
      if (
        (values.armorBlockingValue !== undefined || values.armorWeight !== undefined) &&
        item.slot !== 'armor'
      ) {
        problems.push({
          item: item.id,
          code: 'invalidValues',
          message: 'armor values need an armor item',
        });
        continue;
      }
    }
    const equip = applyValues(baseEquip, values);
    if (typeof equip === 'string') {
      problems.push({ item: item.id, code: 'invalidValues', message: equip });
      continue;
    }
    const baseIrWeaponRows = rawIrWeapons.filter((row) => row.goodType === baseIr?.typeId);
    const baseContentWeaponRows =
      content === null || baseContent === undefined
        ? []
        : content.weapons.filter((row) => row.goodType === baseContent.typeId);
    if (item.slot === 'weapon' && baseIrWeaponRows.length === 0 && baseContentWeaponRows.length === 0) {
      problems.push({
        item: item.id,
        code: 'missingWeapon',
        message: `base item "${item.base}" has no weapon row`,
      });
      continue;
    }
    const baseIrArmorRows = rawIrArmor.filter((row) => row.goodType === baseIr?.typeId);
    const baseContentArmorRows =
      content === null || baseContent === undefined
        ? []
        : content.armor.filter((row) => row.goodType === baseContent.typeId);
    if (item.slot === 'armor' && baseIrArmorRows.length === 0 && baseContentArmorRows.length === 0) {
      problems.push({
        item: item.id,
        code: 'missingArmor',
        message: `base item "${item.base}" has no armor row`,
      });
      continue;
    }
    seenIds.add(item.id);
    seenTypeIds.add(item.typeId);
    valid.push({
      item,
      base: item.base,
      baseTypeId: baseEquip === undefined ? 0 : (baseContent?.typeId ?? baseIr?.typeId ?? 0),
    });

    newIrGoods.push({
      // A script joins goods by `name` before `id`; the base good's name would hide the item's slug.
      ...withoutGoodName(baseIr ?? { typeId: item.typeId, id: item.id }),
      typeId: item.typeId,
      id: item.id,
      equip,
      artBase: item.base,
      ...(item.ground === undefined ? {} : { groundArt: item.ground }),
    });
    if (baseContent !== undefined) {
      const good: GoodType = {
        ...baseContent,
        typeId: item.typeId,
        id: item.id,
        name: item.name,
        equip,
        artBase: item.base,
      };
      newContentGoods.push(good);
    }

    const plans: WeaponPlan[] = [];
    for (const row of baseIrWeaponRows) {
      const plan: WeaponPlan = {
        tribeType: row.tribeType,
        typeId: row.typeId,
        jobType: row.jobType,
        id: row.id,
        newTypeId: takeWeaponTypeId(row.tribeType),
        used: false,
      };
      plans.push(plan);
      const clone = applyWeaponValues(
        { ...row, typeId: plan.newTypeId, goodType: item.typeId, name: item.name },
        values,
      );
      newIrWeapons.push(clone);
    }
    for (const row of baseContentWeaponRows) {
      const plan = plans.find(
        (each) =>
          !each.used &&
          each.tribeType === row.tribeType &&
          each.typeId === row.typeId &&
          each.jobType === row.jobType &&
          each.id === row.id,
      );
      let newTypeId: number;
      if (plan !== undefined) {
        plan.used = true;
        newTypeId = plan.newTypeId;
      } else {
        newTypeId = takeWeaponTypeId(row.tribeType);
      }
      const clone = applyWeaponValues(
        { ...row, typeId: newTypeId, goodType: item.typeId, name: item.name },
        values,
      );
      newContentWeapons.push(clone);
    }

    for (const row of baseIrArmorRows) {
      newIrArmor.push({ ...row, goodType: item.typeId });
    }
    for (const row of baseContentArmorRows) {
      const clone: ArmorType = {
        ...row,
        id: `${row.id}_${item.id}`,
        goodType: item.typeId,
        ...(values?.armorWeight === undefined ? {} : { weight: values.armorWeight }),
        ...(values?.armorBlockingValue === undefined ? {} : { blockingValue: values.armorBlockingValue }),
      };
      newContentArmor.push(clone);
    }
  }

  if (valid.length === 0) return { ir, content, problems };

  const cleanIrBuildings = stripItemBuildings(rawIrBuildings, oldCustomTypeIds);
  const cleanContentBuildings =
    content === null ? [] : stripItemBuildings(content.buildings, oldCustomTypeIds);
  let irBuildings: readonly IrBuilding[] = cleanIrBuildings;
  let contentBuildings: readonly BuildingType[] = cleanContentBuildings;
  for (const { item, baseTypeId } of valid) {
    irBuildings = withItemBuildings(irBuildings, baseTypeId, item.typeId);
    contentBuildings = withItemBuildings(contentBuildings, baseTypeId, item.typeId);
  }

  const pairs = valid.map(({ item, baseTypeId }) => ({ baseTypeId, typeId: item.typeId }));
  const irTribes = withItemTribes(rawIrTribes, pairs, oldCustomTypeIds);
  const contentTribes =
    content === null
      ? null
      : withItemTribes(content.tribes as readonly ContentTribe[], pairs, oldCustomTypeIds);
  const irVehicles = withItemVehicles(rawIrVehicles, pairs, oldCustomTypeIds);

  const newIrWalk: GfxWalkAtomicRow[] = [];
  const newContentWalk: NonNullable<ContentSet['gfxWalkAtomics']>[number][] = [];
  const newIrPipeline: GatheringPipelineRow[] = [];
  const newContentPipeline: NonNullable<ContentSet['gatheringPipeline']>[number][] = [];
  for (const { item, baseTypeId } of valid) {
    for (const row of ir.gfxWalkAtomics ?? []) {
      if (row.goodType === baseTypeId) newIrWalk.push({ ...row, goodType: item.typeId });
    }
    for (const row of content?.gfxWalkAtomics ?? []) {
      if (row.goodType === baseTypeId) newContentWalk.push({ ...row, goodType: item.typeId });
    }
    for (const row of ir.gatheringPipeline ?? []) {
      if (row.goodType === baseTypeId || row.goodId === item.base) {
        newIrPipeline.push({ ...row, goodType: item.typeId, goodId: item.id });
      }
    }
    for (const row of content?.gatheringPipeline ?? []) {
      if (row.goodType === baseTypeId || row.goodId === item.base) {
        newContentPipeline.push({ ...row, goodType: item.typeId, goodId: item.id });
      }
    }
  }

  const irOut: ContentIr = {
    ...ir,
    goods: [...baseIrGoods, ...newIrGoods],
    weapons: [
      ...rawIrWeapons.filter((row) => row.goodType === undefined || !oldCustomTypeIds.has(row.goodType)),
      ...newIrWeapons,
    ],
    armor: [
      ...rawIrArmor.filter((row) => row.goodType === undefined || !oldCustomTypeIds.has(row.goodType)),
      ...newIrArmor,
    ],
    buildings: irBuildings,
    tribes: irTribes,
    vehicles: irVehicles,
    gfxWalkAtomics: [
      ...(ir.gfxWalkAtomics ?? []).filter((row) => !oldCustomTypeIds.has(row.goodType)),
      ...newIrWalk,
    ],
    gatheringPipeline: [
      ...(ir.gatheringPipeline ?? []).filter(
        (row) => !oldCustomTypeIds.has(row.goodType) && !customIds.has(row.goodId),
      ),
      ...newIrPipeline,
    ],
  };

  if (content === null) return { ir: irOut, content: null, problems };
  const contentOut: ContentSet = {
    ...content,
    goods: [...baseContentGoods, ...newContentGoods],
    weapons: [
      ...content.weapons.filter((row) => row.goodType === undefined || !oldCustomTypeIds.has(row.goodType)),
      ...newContentWeapons,
    ],
    armor: [
      ...content.armor.filter((row) => row.goodType === undefined || !oldCustomTypeIds.has(row.goodType)),
      ...newContentArmor,
    ],
    buildings: contentBuildings as ContentSet['buildings'],
    tribes: contentTribes as ContentSet['tribes'],
    vehicles: withItemVehicles(content.vehicles, pairs, oldCustomTypeIds) as ContentSet['vehicles'],
    gfxWalkAtomics: [
      ...content.gfxWalkAtomics.filter((row) => !oldCustomTypeIds.has(row.goodType)),
      ...newContentWalk,
    ],
    gatheringPipeline: [
      ...content.gatheringPipeline.filter(
        (row) => !oldCustomTypeIds.has(row.goodType) && !customIds.has(row.goodId),
      ),
      ...newContentPipeline,
    ],
  };
  return { ir: irOut, content: contentOut, problems };
}
