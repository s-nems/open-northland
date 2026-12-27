import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  PROTOCOL_VERSION,
  type RankedPhase,
  type RankedPlayerView,
  type RoomSummary,
  type RoomView,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';

/** The player's nick in every test. */
export const NICK = 'Astrid';

/** The player's own room, as the relay shows it to those in it. */
export function room(state: RoomView['state']): RoomView {
  return {
    id: 'room1',
    creator: NICK,
    mapRevision: 0,
    locked: false,
    state,
    settings: {
      name: 'Expedition',
      world: { kind: 'map', mapId: 'forest' },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      kickedSeatMode: 'idle',
    },
    seats: [{ player: 0, mode: 'human', claimable: true, offers: [], color: 0, nick: NICK, ready: true }],
    members: [
      {
        nick: NICK,
        seat: 0,
        connected: true,
        compatibility: { content: 'a', map: 'b', client: 'test', version: 'dev', protocol: PROTOCOL_VERSION },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}

/** The player's own room as a ranked one in `phase`, without its players. */
export const duel = (phase: RankedPhase): RoomView => ({
  ...room(phase === 'open' ? 'lobby' : 'running'),
  ranked: {
    phase,
    choice: { kind: 'veto' },
    rulesRevision: 0,
    mapId: null,
    mapPool: ['forest'],
    speeds: [3],
    nationPool: [1],
    vetoes: 0,
    players: [],
    stakes: null,
    setback: null,
  },
});

/** A player of a ranked room. */
export const rankedPlayer = (name: string, more: Partial<RankedPlayerView> = {}): RankedPlayerView => ({
  account: name.toLowerCase(),
  name,
  nick: name,
  rating: 1523,
  games: 19,
  won: 12,
  lost: 7,
  inside: true,
  gaveUp: false,
  ready: false,
  pausesLeft: 3,
  awayLeftMs: 0,
  ...more,
});

/** Bjorn's open room in the list of a lobby, named by its id. */
export const roomSummary = (id: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: id,
  state: 'lobby',
  members: ['Bjorn'],
  seats: 4,
  world: { kind: 'map', mapId: 'forest' },
  locked: false,
  playedMs: null,
  ...more,
});
/** The same, ranked. */
export const rankedSummary = (id: string, more: Partial<RoomSummary> = {}): RoomSummary =>
  roomSummary(id, {
    seats: 2,
    world: { kind: 'map', mapId: UNDRAWN_MAP_ID },
    ranked: { choice: { kind: 'veto' }, speed: 2, rating: 1523, account: 'b' },
    ...more,
  });
