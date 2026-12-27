import { isDeepStrictEqual } from 'node:util';
import {
  MAX_SEED,
  type OfficialMap,
  type RankedSeat,
  type RoomSeatSetup,
  type RoomSettings,
  sameLobbySettings,
} from '@open-northland/net-protocol';
import type { OfficialHost } from '../official-host.js';

/** The colours of the first and the second seat of a pair, blue and green. Red, the usual second colour,
 *  is also worn by maps' own scripted camps, which would pass for the second player's. */
const RANKED_COLORS = [0, 4] as const;

/** What one client read from the room's map. */
export interface RankedSetup {
  readonly settings: RoomSettings;
  readonly seats: readonly RoomSeatSetup[];
}

/** The options the room's settings are compared without: which of them a map has only a client can say. */
function withoutOptions({ options: _options, ...settings }: RoomSettings): RoomSettings {
  return settings;
}

/** Whether `setup` plays `map` by the room's own `settings` and has every seat a match on it needs. */
export function setupFits(setup: RankedSetup, settings: RoomSettings, map: OfficialMap): boolean {
  if (setup.settings.initialSave !== undefined) return false;
  if (!isDeepStrictEqual(setup.settings.world, settings.world)) return false;
  if (!sameLobbySettings(withoutOptions(setup.settings), withoutOptions(settings))) return false;
  const open = new Map<number, RoomSeatSetup>();
  for (const seat of setup.seats) if (seat.claimable) open.set(seat.player, seat);
  // Which pair is drawn is not told before the start, so each of them has to be playable.
  return map.pairs.every(
    (pair) =>
      pair.every((player) => open.get(player)?.authoredTribe !== undefined) &&
      [...open.values()].every((seat) => pair.includes(seat.player) || seat.offers.includes('absent')),
  );
}

export function sameSetup(a: RankedSetup, b: RankedSetup): boolean {
  return isDeepStrictEqual(a, b);
}

/** What the relay draws once both setups agree. `seats` holds the players' places in their order. */
export interface RankedDraw {
  readonly seed: number;
  readonly seats: readonly Omit<RankedSeat, 'nick'>[];
  readonly colors: ReadonlyMap<number, number>;
}

/** Which pair meets, which player takes which side, one nation of each player's choice, and the seed. */
export function drawMatch(
  map: OfficialMap,
  choices: readonly (readonly number[])[],
  random: OfficialHost['random'],
): RankedDraw {
  const pair = drawn(map.pairs, random);
  const side = random(pair.length);
  const seats = choices.map((nations, i) => ({
    seat: at(pair, (side + i) % pair.length),
    nation: drawn(nations, random),
  }));
  return {
    seed: random(MAX_SEED + 1),
    seats,
    colors: new Map(pair.map((seat, i) => [seat, at(RANKED_COLORS, i)])),
  };
}

export function drawn<T>(from: readonly T[], random: OfficialHost['random']): T {
  return at(from, random(from.length));
}

/** The agreed seats as the match plays them: the drawn ones in their nation and colour, the other open
 *  ones out of the game, the map's own as it authors them. */
export function matchSeats(
  seats: readonly RoomSeatSetup[],
  { seats: taken, colors }: Pick<RankedDraw, 'seats' | 'colors'>,
): readonly RoomSeatSetup[] {
  return seats.map((seat) => {
    if (!seat.claimable) return seat;
    const player = taken.find((each) => each.seat === seat.player);
    if (player === undefined) return { ...seat, mode: 'absent' };
    return { ...seat, tribe: player.nation, color: colors.get(seat.player) ?? seat.color };
  });
}

function at<T>(list: readonly T[], index: number): T {
  const entry = list[index];
  if (entry === undefined) throw new Error(`nothing at ${index} of ${list.length}`);
  return entry;
}
