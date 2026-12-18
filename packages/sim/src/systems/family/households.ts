import type { BuildingType } from '@open-northland/data';
import {
  Age,
  Building,
  Evicted,
  Marriage,
  ownerOf,
  Residence,
  recordGoods,
  stockpileEntries,
  WALK_RANGE_NODES,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { heldJobOf, isFood, jobIgnoresHomeHouse } from '../readviews/index.js';
import { EntityReferences } from '../spatial/entity-references.js';
import { accessibleStockAmounts, setAccessibleStockAmount } from '../stores/index.js';
import { homeFamilyCapacity } from './home-quality.js';

/** Whether `house` is a home building, built or not. */
export function isHome(world: World, ctx: SystemContext, house: Entity): boolean {
  return homeTypeOf(world, ctx, house) !== undefined;
}

/** The `home`-kind {@link BuildingType} of a house entity, including one still under construction. */
export function homeTypeOf(world: World, ctx: SystemContext, house: Entity): BuildingType | undefined {
  const b = world.isAlive(house) ? world.tryGet(house, Building) : undefined;
  return b === undefined ? undefined : homeKindOf(ctx, b.buildingType);
}

function homeKindOf(ctx: SystemContext, buildingType: number): BuildingType | undefined {
  const type = contentIndex(ctx.content).buildings.get(buildingType);
  return type?.kind === 'home' ? type : undefined;
}

/**
 * The farthest a settler's home door may lie, in map points (hex node distance, one per walked step),
 * for it to walk home to eat or sleep: the normal walk range. Original behavior: a home errand is a walk
 * of that range, or along linked signposts beyond it. Owner's rule: no signpost leg, so a settler working
 * across the map serves its needs near its work instead of crossing the map.
 */
export const HOME_ERRAND_RANGE_NODES = WALK_RANGE_NODES;

/**
 * The house `e` goes back to for sleep, prayer and food: its residence, unless its trade is one
 * `jobtypes.ini` marks `ignoresHomeHouseFlag` (scout, trader, every soldier and hero). Original behavior:
 * such a settler keeps its family's house but serves every need away from it.
 */
export function homeUsedBy(world: World, ctx: SystemContext, e: Entity): Entity | undefined {
  const home = world.tryGet(e, Residence)?.home;
  if (home === undefined || jobIgnoresHomeHouse(ctx.content, heldJobOf(world, ctx.content, e)))
    return undefined;
  return home;
}

/** The `home`-kind {@link BuildingType} of a completed house entity. */
export function builtHomeType(world: World, ctx: SystemContext, house: Entity): BuildingType | undefined {
  const b = world.isAlive(house) ? world.tryGet(house, Building) : undefined;
  return b === undefined || b.built < ONE ? undefined : homeKindOf(ctx, b.buildingType);
}

/** The settlers living in `house`, ascending entity id. */
const residentIndexes = new WeakMap<World, EntityReferences<{ home: Entity; since: number }>>();

export function residentsOf(world: World, house: Entity): readonly Entity[] {
  let index = residentIndexes.get(world);
  if (index === undefined) {
    const created = new EntityReferences(world, Residence, (value) => value.home);
    world.registerCacheVerifier('residentsOf', () => created.verify());
    residentIndexes.set(world, created);
    index = created;
  }
  return index.at(house);
}

/** Unhouse every family living in `house`, for a home leaving the map. */
export function evictResidentsOf(world: World, house: Entity): void {
  for (const e of residentsOf(world, house)) world.remove(e, Residence);
}

/**
 * A settler's household - itself, its living spouse, and their still-growing child - the unit the
 * `assignHouse` command moves as one. A grown child has left the family.
 */
export function familyOf(world: World, e: Entity): Entity[] {
  const family = [e];
  const marriage = world.tryGet(e, Marriage);
  if (marriage !== undefined) {
    if (world.isAlive(marriage.spouse)) family.push(marriage.spouse);
    const child = marriage.child;
    if (child !== null && world.isAlive(child) && isMinor(world, child)) family.push(child);
  }
  return family;
}

/** Whether `child` is still growing up; only a born-young settler carries an {@link Age}. */
export function isMinor(world: World, child: Entity): boolean {
  return world.has(child, Age);
}

/**
 * The distinct families living in `house`, each as its member list. A family is an adult, its living
 * cohabiting spouse, and the couple's still-growing child; a resident minor whose parents are gone forms
 * its own one-member household. Authored: `homeSize` (`houses.ini` `logichomesize` 1..5) caps families,
 * not heads, and this grouping is that capacity's unit. Group order follows the lowest member id.
 */
export function familiesOf(world: World, house: Entity): Entity[][] {
  const residents = residentsOf(world, house);
  const residentSet = new Set(residents);
  const groups = new Map<Entity, Entity[]>(); // keyed by the family head - the couple's lower adult id
  const headByChild = new Map<Entity, Entity>();
  const minors: Entity[] = [];
  for (let i = 0; i < residents.length; i++) {
    const e = residents[i] as Entity;
    if (isMinor(world, e)) {
      minors.push(e);
      continue;
    }
    const marriage = world.tryGet(e, Marriage);
    const spouse =
      marriage !== undefined && world.isAlive(marriage.spouse) && residentSet.has(marriage.spouse)
        ? marriage.spouse
        : undefined;
    const head = spouse !== undefined && spouse < e ? spouse : e;
    const group = groups.get(head);
    if (group === undefined) groups.set(head, [e]);
    else group.push(e);
    const child = marriage?.child;
    if (child != null && residentSet.has(child)) headByChild.set(child, head);
  }
  for (let i = 0; i < minors.length; i++) {
    const minor = minors[i] as Entity;
    const head = headByChild.get(minor);
    const parents = head !== undefined ? groups.get(head) : undefined;
    if (parents !== undefined) parents.push(minor);
    else groups.set(minor, [minor]);
  }
  return [...groups.values()];
}

/** Scratch of {@link familyCountOf}: the group keys found, and each resident child with its parents'
 *  head. A home holds a handful of residents, so the lists are searched linearly. */
const keyScratch: Entity[] = [];
const childScratch: Entity[] = [];
const childHeadScratch: Entity[] = [];

function listed(list: readonly Entity[], count: number, e: Entity): boolean {
  for (let i = 0; i < count; i++) if (list[i] === e) return true;
  return false;
}

/** How many families {@link familiesOf} finds in `house`, without building them: the seats' housing
 *  plans ask it of every home. */
export function familyCountOf(world: World, house: Entity): number {
  const residents = residentsOf(world, house);
  let keys = 0;
  let children = 0;
  for (let i = 0; i < residents.length; i++) {
    const e = residents[i] as Entity;
    if (isMinor(world, e)) continue;
    const marriage = world.tryGet(e, Marriage);
    const cohabits =
      marriage !== undefined && world.isAlive(marriage.spouse) && residents.includes(marriage.spouse);
    const head = cohabits && marriage.spouse < e ? marriage.spouse : e;
    if (!listed(keyScratch, keys, head)) keyScratch[keys++] = head;
    const child = marriage?.child;
    if (child == null || !residents.includes(child)) continue;
    let at = 0;
    while (at < children && childScratch[at] !== child) at++;
    childScratch[at] = child;
    childHeadScratch[at] = head; // the later parent's head wins, as the map write does
    if (at === children) children++;
  }
  for (let i = 0; i < residents.length; i++) {
    const minor = residents[i] as Entity;
    if (!isMinor(world, minor)) continue;
    let at = 0;
    while (at < children && childScratch[at] !== minor) at++;
    const withParents = at < children && listed(keyScratch, keys, childHeadScratch[at] as Entity);
    if (!withParents && !listed(keyScratch, keys, minor)) keyScratch[keys++] = minor;
  }
  return keys;
}

/**
 * Reserve `house` for `e`'s household, where `e` is a settler. The reservation may be made while the home
 * is under construction; household drives continue to require {@link builtHomeType} before using it.
 * Refuses a home without a free family slot ({@link homeFamilyCapacity}); any tribe's home on the
 * settler's side will do.
 */
export function moveFamilyInto(world: World, ctx: SystemContext, e: Entity, house: Entity): void {
  const type = homeTypeOf(world, ctx, house);
  if (type === undefined) return;
  const family = familyOf(world, e);
  const members = new Set(family);
  // The mover's own household is excluded, so a re-assign into the same home costs no extra slot.
  const others = familiesOf(world, house).filter((fam) => !fam.some((m) => members.has(m))).length;
  if (others + 1 > homeFamilyCapacity(world, ctx, house, type)) return; // no free family slot
  for (const member of family) settleIn(world, member, house, ctx.tick);
}

/**
 * Make `e` live in `home` from `tick`, every {@link Residence} write's one path: a move drops the old home,
 * one into the home it already lives in keeps its move-in tick, and either ends an {@link Evicted} claim.
 */
export function settleIn(world: World, e: Entity, home: Entity, tick: number): void {
  if (world.tryGet(e, Residence)?.home !== home) world.add(e, Residence, { home, since: tick });
  world.remove(e, Evicted);
}

/** Total edible units ({@link isFood}) in `house`'s accessible inventory - the family larder. */
export function storedFoodUnits(world: World, ctx: SystemContext, house: Entity): number {
  const stock = accessibleStockAmounts(world, house);
  if (stock === undefined) return 0;
  let total = 0;
  // An integer sum is order-free, so it skips the sorted view and destructured entries, both of which
  // allocate; hunger, hoarding and child-order planning read it per settler.
  for (const goodType of stock.keys()) {
    const amount = stock.get(goodType) ?? 0;
    if (amount > 0 && isFood(ctx, goodType)) total += amount;
  }
  return total;
}

/**
 * Consume `units` edible units from `house`'s accessible inventory, lowest goodType first; a shortfall consumes what
 * is there.
 */
export function consumeFoodUnits(world: World, ctx: SystemContext, house: Entity, units: number): void {
  const stock = accessibleStockAmounts(world, house);
  if (stock === undefined) return;
  let left = units;
  for (const [goodType, amount] of stockpileEntries({ amounts: stock })) {
    if (left <= 0) break;
    if (amount <= 0 || !isFood(ctx, goodType)) continue;
    const take = Math.min(amount, left);
    setAccessibleStockAmount(world, house, goodType, amount - take);
    recordGoods(world, ownerOf(world, house), 'goodsConsumed', goodType, take);
    left -= take;
  }
}
