import type { ComputerDifficulty, SeatMode } from '@open-northland/lockstep';
import { MAX_SEATS, MAX_TRIBE_ID } from '../limits.js';
import type { RoomSeatSetup, RoomSeatView, VacantSeatMode } from '../messages.js';
import { asArray, asBoolean, asCount, asOneOf, asRecord, keysOf } from '../untrusted.js';
import { parseNick } from './text.js';

const SEAT_MODES = keysOf<SeatMode>({
  human: true,
  'map-ai': true,
  computer: true,
  idle: true,
  absent: true,
});
export const VACANT_SEAT_MODES = keysOf<VacantSeatMode>({
  'map-ai': true,
  computer: true,
  idle: true,
  absent: true,
});
export const COMPUTER_DIFFICULTIES = keysOf<ComputerDifficulty>({ easy: true, medium: true, hard: true });

/** Seats arrive in ascending order, the order the descriptor holds them to. */
export function parseSeatSetups(value: unknown, at: string): readonly RoomSeatSetup[] {
  const seats = asArray(value, at);
  if (seats.length > MAX_SEATS) throw new Error(`${at}: more than ${MAX_SEATS} seats`);
  let previous = -1;
  return seats.map((entry, i) => {
    const raw = asRecord(entry, `${at}[${i}]`);
    const player = parseSeatIndex(raw.player, `${at}[${i}].player`);
    if (player <= previous) throw new Error(`${at}[${i}]: seat ${player} out of ascending order`);
    previous = player;
    const mode = asOneOf(raw.mode, VACANT_SEAT_MODES, `${at}[${i}].mode`);
    const offers = parseSeatOffers(raw.offers, `${at}[${i}].offers`);
    const claimable = asBoolean(raw.claimable, `${at}[${i}].claimable`);
    validateSeatControl(mode, claimable, offers, `${at}[${i}]`);
    if (!offers.includes(mode)) throw new Error(`${at}[${i}]: seat ${player} does not offer ${mode}`);
    return {
      player,
      mode,
      offers,
      claimable,
      color: asCount(raw.color, `${at}[${i}].color`),
      ...parseSeatTribes(raw, `${at}[${i}]`, false),
      ...parseSeatDifficulty(raw, `${at}[${i}]`),
    };
  });
}

/** A seat's authored and current tribe. A setup may leave the current one out, meaning the authored
 *  one; a view carries both or neither. Neither is allowed without an authored tribe. */
function parseSeatTribes(
  raw: Record<string, unknown>,
  at: string,
  paired: boolean,
): { readonly authoredTribe?: number; readonly tribe?: number } {
  if (raw.authoredTribe === undefined) {
    if (raw.tribe !== undefined)
      throw new Error(`${at}.tribe: a seat without an authored tribe has no choice`);
    return {};
  }
  const authoredTribe = parseTribe(raw.authoredTribe, `${at}.authoredTribe`);
  if (raw.tribe === undefined) {
    if (paired) throw new Error(`${at}.tribe: missing beside the authored tribe`);
    return { authoredTribe };
  }
  return { authoredTribe, tribe: parseTribe(raw.tribe, `${at}.tribe`) };
}

function parseSeatDifficulty(
  raw: Record<string, unknown>,
  at: string,
): { readonly difficulty?: ComputerDifficulty } {
  return raw.difficulty === undefined
    ? {}
    : { difficulty: asOneOf(raw.difficulty, COMPUTER_DIFFICULTIES, `${at}.difficulty`) };
}

function parseSeatOffers(value: unknown, at: string): readonly VacantSeatMode[] {
  const offers = asArray(value, at).map((mode, i) => asOneOf(mode, VACANT_SEAT_MODES, `${at}[${i}]`));
  if (offers.length === 0) throw new Error(`${at}: a seat offers at least one mode`);
  if (new Set(offers).size !== offers.length) throw new Error(`${at}: repeated mode`);
  return offers;
}

function validateSeatControl(
  mode: RoomSeatView['mode'],
  claimable: boolean,
  offers: readonly VacantSeatMode[],
  at: string,
): void {
  if (offers.includes('map-ai') && (claimable || offers.length !== 1)) {
    throw new Error(`${at}: map-ai is reserved and cannot offer another mode`);
  }
  if (mode === 'human') {
    if (!claimable) throw new Error(`${at}: a reserved seat cannot be human`);
  }
  if ((mode === 'map-ai') !== offers.includes('map-ai')) {
    throw new Error(`${at}: map-ai control must stay on its reserved seat`);
  }
}

export function parseRoomSeatView(value: unknown, at: string): RoomSeatView {
  const raw = asRecord(value, at);
  const mode = asOneOf(raw.mode, SEAT_MODES, `${at}.mode`);
  const claimable = asBoolean(raw.claimable, `${at}.claimable`);
  const offers = parseSeatOffers(raw.offers, `${at}.offers`);
  validateSeatControl(mode, claimable, offers, at);
  return {
    player: parseSeatIndex(raw.player, `${at}.player`),
    mode,
    claimable,
    offers,
    color: asCount(raw.color, `${at}.color`),
    ...parseSeatTribes(raw, at, true),
    ...parseSeatDifficulty(raw, at),
    nick: raw.nick === null ? null : parseNick(raw.nick, `${at}.nick`),
    ready: asBoolean(raw.ready, `${at}.ready`),
  };
}

export function parseSeatIndex(value: unknown, at: string): number {
  const player = asCount(value, at);
  if (player >= MAX_SEATS) throw new Error(`${at}: seat ${player} is past the last seat ${MAX_SEATS - 1}`);
  return player;
}

export function parseTribe(value: unknown, at: string): number {
  const tribe = asCount(value, at);
  if (tribe < 1 || tribe > MAX_TRIBE_ID)
    throw new Error(`${at}: tribe ${tribe} is outside 1..${MAX_TRIBE_ID}`);
  return tribe;
}
