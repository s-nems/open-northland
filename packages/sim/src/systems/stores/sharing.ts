import { BUILDING_KIND, type ContentSet } from '@open-northland/data';
import {
  alliedPlayers,
  Building,
  isValidPlayer,
  MAX_PLAYERS,
  ownerOf,
  playerBit,
  playerTradeOffers,
  StoreSharing,
  storeSharedWith,
  UnderConstruction,
  Upgrading,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { HEADQUARTERS_BUILDING_ID } from '../readviews/buildings.js';

/** Whether a building type is a storehouse its owner may open to allies: every level of the storehouse,
 *  never the headquarters. Owner ruling. */
export function isShareableStoreType(ctx: ContentContext, buildingType: number): boolean {
  const row = contentIndex(ctx.content).buildings.get(buildingType);
  return row !== undefined && buildingRowIsShareableStore(row);
}

/** {@link isShareableStoreType} on a content row, for a reader holding the rows rather than the set. */
export function buildingRowIsShareableStore(
  row: Pick<ContentSet['buildings'][number], 'kind' | 'id'>,
): boolean {
  return row.kind === BUILDING_KIND.storage && row.id !== HEADQUARTERS_BUILDING_ID;
}

/** Whether `owner` may open `store` to `other`: a finished storehouse of its own that carries no posted
 *  trade offer, and another player with whom it holds `friend` both ways. */
export function canShareStoreWith(
  world: World,
  ctx: ContentContext,
  store: Entity,
  owner: number,
  other: number,
): boolean {
  if (!world.isAlive(store) || ownerOf(world, store) !== owner) return false;
  const building = world.tryGet(store, Building);
  if (building === undefined || !standsFinished(world, store)) return false;
  if (!isShareableStoreType(ctx, building.buildingType)) return false;
  if (playerTradeOffers(world).some((offer) => offer.house === store)) return false;
  return sharingPartners(world, owner, other);
}

/** Whether `store` is neither a site nor being raised a level: an upgrade puts its shelves away, and
 *  its panel shows no storage to close the sharing from. */
function standsFinished(world: World, store: Entity): boolean {
  return !world.has(store, UnderConstruction) && !world.has(store, Upgrading);
}

function sharingPartners(world: World, owner: number, other: number): boolean {
  if (!isValidPlayer(other) || other === owner) return false;
  return alliedPlayers(world, owner, other);
}

/** Open `store` to `other` or close it to them, as {@link canShareStoreWith} allows; closing is never
 *  refused. A change is announced to both players. */
export function setStoreShared(
  world: World,
  ctx: SystemContext,
  store: Entity,
  owner: number,
  other: number,
  shared: boolean,
): void {
  if (!world.isAlive(store) || ownerOf(world, store) !== owner || !isValidPlayer(other)) return;
  // A store that changed hands this tick still carries its last owner's allies: they are not this one's.
  const open = world.tryGet(store, StoreSharing)?.by === owner ? storeSharedWith(world, store) : 0;
  const bit = playerBit(other);
  if (((open & bit) !== 0) === shared) return;
  if (shared && !canShareStoreWith(world, ctx, store, owner, other)) return;
  writeSharing(world, store, owner, shared ? open | bit : open & ~bit);
  ctx.events.emit({ kind: 'storeSharingChanged', entity: store, owner, other, shared });
}

function writeSharing(world: World, store: Entity, owner: number, players: number): void {
  if (players === 0) world.remove(store, StoreSharing);
  else if (world.tryGet(store, StoreSharing)?.by === owner) world.mut(store, StoreSharing).players = players;
  else world.add(store, StoreSharing, { by: owner, players });
}

/**
 * Close every shared storehouse to the players it may no longer be open to: an ally whose friendship
 * ended either way, and everyone once the store changed hands or its upgrade began. Sharing never comes
 * back by itself, so a renewed alliance shares nothing until the owner opens the store again. An errand
 * already walking to the store ends as it set out: closing turns away the plans made after it. Costs one
 * pass over the shared storehouses.
 */
export function storeSharingSystem(world: World, ctx: SystemContext): void {
  const closing: Entity[] = [];
  for (const store of world.query(StoreSharing)) {
    if (keptPlayers(world, store) !== world.get(store, StoreSharing).players) closing.push(store);
  }
  if (closing.length === 0) return;
  // Ascending id, so the announcements leave in one order whatever the store's insertion order.
  closing.sort((a, b) => a - b);
  for (const store of closing) {
    const { by, players } = world.get(store, StoreSharing);
    const kept = keptPlayers(world, store);
    writeSharing(world, store, by, kept);
    for (let other = 0; other < MAX_PLAYERS; other++) {
      if ((players & ~kept & playerBit(other)) === 0) continue;
      ctx.events.emit({ kind: 'storeSharingChanged', entity: store, owner: by, other, shared: false });
    }
  }
}

/** The players of `store`'s sharing mask it may stay open to. */
function keptPlayers(world: World, store: Entity): number {
  const { by, players } = world.get(store, StoreSharing);
  if (ownerOf(world, store) !== by || !standsFinished(world, store)) return 0;
  let kept = 0;
  for (let other = 0; other < MAX_PLAYERS; other++) {
    if ((players & playerBit(other)) !== 0 && sharingPartners(world, by, other)) kept |= playerBit(other);
  }
  return kept;
}
