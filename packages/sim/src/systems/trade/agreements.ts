import {
  alliedPlayers,
  Building,
  diplomacyStance,
  isForeignHouse,
  isMachinePlayer,
  isMatchParticipant,
  MissionObjectId,
  matchParticipantBits,
  ownerOf,
  type PlayerTradeOffer,
  playerTradeOffers,
  type TradeAgreement,
  type TradeOfferChoice,
  type TradeRouteView,
  tradeAgreements,
} from '../../components/index.js';
import { ONE } from '../../core/fixed.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import type { ContentContext } from '../context.js';
import { playerOfferActive, playerOfferState, postedOffersAt } from './offers.js';

/** One agreement a house offers, with its index in the map's table. */
export interface HouseAgreement {
  readonly index: number;
  readonly agreement: DeepReadonly<TradeAgreement>;
}

/** One offer a house lists for a visiting trader (visitor's view: `give` is what the visitor gives,
 *  `take` what it takes): a map agreement (`remaining` null) or a player's posted offer. */
export interface TradeOffer {
  readonly source: 'map' | 'player';
  readonly id: number;
  readonly house: Entity;
  readonly owner: number;
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
  /** Full exchanges left; null for an unlimited player offer or a map agreement. */
  readonly remaining: number | null;
}

function mapOfferView(world: World, house: Entity, entry: HouseAgreement): TradeOffer {
  return {
    source: 'map',
    id: entry.index,
    house,
    owner: ownerOf(world, house) ?? -1,
    giveGood: entry.agreement.giveGood,
    giveAmount: entry.agreement.giveAmount,
    takeGood: entry.agreement.takeGood,
    takeAmount: entry.agreement.takeAmount,
    remaining: null,
  };
}

/** A posted offer in the visitor's view: the sides and amounts are swapped from the poster's record. */
export function playerOfferView(offer: DeepReadonly<PlayerTradeOffer>): TradeOffer {
  return {
    source: 'player',
    id: offer.id,
    house: offer.house,
    owner: offer.owner,
    giveGood: offer.takeGood,
    giveAmount: offer.takeAmount,
    takeGood: offer.giveGood,
    takeAmount: offer.giveAmount,
    remaining: offer.remaining,
  };
}

/**
 * Whether `house` is one a map's agreements can apply to: a standing house whose owner is no human
 * player. Reading: the original registers an agreement for every house but one of a player of the
 * `human player` type (its player-type names are `none`, `human player`, `ai player`), and the corpus
 * bears it out: most trade houses belong to ordinary computer seats. A seat outside the match is no
 * human player either, and a world with no match set up gates nothing. Approximation: an idle seat the
 * lobby left on the map is a participant without the marker, so it reads as human; no corpus trade
 * house stands on one.
 */
export function isTradingHouse(world: World, house: Entity): boolean {
  const building = world.tryGet(house, Building);
  if (building === undefined || building.built !== ONE) return false;
  const owner = ownerOf(world, house);
  if (matchParticipantBits(world) === 0 || owner === undefined) return true;
  return !isMatchParticipant(world, owner) || isMachinePlayer(world, owner);
}

/** The agreements `house` offers, in table order; empty for a house that trades on none. */
export function agreementsAt(world: World, house: Entity): HouseAgreement[] {
  const id = world.tryGet(house, MissionObjectId)?.id;
  if (id === undefined || !isTradingHouse(world, house)) return [];
  const offered: HouseAgreement[] = [];
  tradeAgreements(world).forEach((agreement, index) => {
    if (agreement.missionId === id) offered.push({ index, agreement });
  });
  return offered;
}

/** Whether the trader's player and `house`'s owner each hold `friend` toward the other. */
export function mutualFriends(world: World, trader: Entity, house: Entity): boolean {
  const player = ownerOf(world, trader);
  const partner = ownerOf(world, house);
  return player !== undefined && partner !== undefined && alliedPlayers(world, player, partner);
}

/** The map agreements `house` lists a visitor. */
export function mapOffersAt(world: World, house: Entity): TradeOffer[] {
  return agreementsAt(world, house).map((entry) => mapOfferView(world, house, entry));
}

/** Every offer `house` lists a visitor: map agreements and its owner's posted offers. */
export function offersAt(world: World, house: Entity): TradeOffer[] {
  const listed = mapOffersAt(world, house);
  for (const offer of postedOffersAt(world, house)) listed.push(playerOfferView(offer));
  return listed;
}

/**
 * The offer the trader's route trades on, or undefined when its choice does not hold: no foreign stop,
 * an unknown offer, an offer of another house, a map partner the trader's player is not on friendly
 * terms with (original behavior: each trip needs only the trader's player to hold `friend` toward the
 * house owner), or a posted offer whose owner is no mutual friend or whose house stopped carrying it.
 * A route whose stops a map script's owner change left both foreign has no house of the trader's own
 * to trade from, and holds none.
 */
export function activeOffer(
  world: World,
  ctx: ContentContext,
  trader: Entity,
  route: TradeRouteView,
): TradeOffer | undefined {
  const [stop, second] = route.stops.filter((s) => isForeignHouse(world, trader, s.house));
  if (stop === undefined || second !== undefined || route.offer === null) return undefined;
  const player = ownerOf(world, trader);
  const partner = ownerOf(world, stop.house);
  if (player === undefined || partner === undefined) return undefined;
  const choice: DeepReadonly<TradeOfferChoice> = route.offer;
  if (choice.source === 'map') {
    const chosen = agreementsAt(world, stop.house).find((offer) => offer.index === choice.id);
    if (chosen === undefined) return undefined;
    if (diplomacyStance(world, player, partner) !== 'friend') return undefined;
    return mapOfferView(world, stop.house, chosen);
  }
  const posted = playerTradeOffers(world).find((offer) => offer.id === choice.id);
  if (posted === undefined || posted.house !== stop.house) return undefined;
  if (playerOfferState(world, ctx, posted) === 'drop') return undefined;
  if (!playerOfferActive(world, posted)) return undefined;
  if (!mutualFriends(world, trader, stop.house)) return undefined;
  return playerOfferView(posted);
}
