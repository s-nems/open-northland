import { PLAYER_COLOR_COUNT } from '@open-northland/content/catalog/roster';
import { isCivilizationTribe, type MapsIndexPlayerSlot, SubMapId } from '@open-northland/data';
import {
  type ComputerDifficulty,
  CUSTOM_RULE_NAMES,
  DEFAULT_LOCAL_PLAYER,
  type GameSession,
  type LocalSeat,
  OBSERVER_SEAT,
  orderedSeats,
  type SeatMode,
  type SessionRules,
  type SessionSeat,
} from '@open-northland/lockstep';
import {
  floatParam,
  formatSearch,
  HUMAN_TRIBE_PARAM,
  intParam,
  SUB_MAP_PARAM,
  seatListParam,
} from '@open-northland/platform/url-params';
import { components } from '@open-northland/sim';
import { fogModeName } from '../fog.js';
import { playerColour } from '../map/roster.js';
import { mapOptionsParam, writeMapOptionsParam } from './map-options.js';
import { CUSTOM_RULE_PARAMS, RESOURCE_YIELD_PARAMS, sessionRuleOverrides } from './session-rules.js';

/**
 * The URL adapter for a session: a `?map=` or `?scene=` search parses into a {@link GameSession}, and
 * the menu serializes one back, so an entry assembles its world from the descriptor rather than from
 * the search.
 */

const { isValidPlayer } = components;

const SEED_VALUES = 2 ** 32;

/** A new match's seed, drawn outside the sim: each match plays another world and another weather. */
export const drawSessionSeed = (): number => Math.floor(Math.random() * SEED_VALUES);

const NO_SEED = -1;
const NO_TRIBE = -1;

/** `?seed=<n>`: the seed that replays a match; null when the search names none. */
export function seedParam(params: URLSearchParams): number | null {
  const seed = intParam(params, 'seed', NO_SEED);
  return seed === NO_SEED || seed >= SEED_VALUES ? null : seed;
}

/** The search that plays a match's world again as a new match: its own search without the seed, so the
 *  entry draws another and the new game's saves list apart from the old one's. */
export function replaySearch(params: URLSearchParams): string {
  const search = new URLSearchParams(params);
  search.delete('seed');
  return formatSearch(search);
}

/** The wall-clock multiplier a session starts at when `?speed=` names none. */
export const DEFAULT_SESSION_SPEED = 1;

/** The seat rows an entry knows before a world exists: a map script's roster read against its
 *  `[multiplayer]` table (`mapLobbySlots`), or the lobby's `maps-index.json` rows. */
export type SessionRosterSlot = Pick<
  MapsIndexPlayerSlot,
  'player' | 'colorId' | 'tribeId' | 'type' | 'claimable'
> &
  Partial<Pick<MapsIndexPlayerSlot, 'aiAllowed' | 'noneAllowed' | 'hidden'>>;

/** An authored computer seat the map never offers to a person; lobby mode choices cannot retype it. */
export function isReservedMapAiSeat(
  slot: Pick<SessionRosterSlot, 'type' | 'claimable' | 'aiAllowed'>,
): boolean {
  return slot.type !== 'none' && !slot.claimable && slot.aiAllowed !== false;
}

/** Whether the computer may play `slot`. A free seat a person may take is always the player's to hand over:
 *  a row without the computer only keeps the seat from starting with it. */
export function computerMayPlay(
  slot: Pick<SessionRosterSlot, 'claimable' | 'aiAllowed' | 'hidden'>,
): boolean {
  return slot.aiAllowed !== false || (slot.claimable && slot.hidden !== true);
}

/** A reserved or hidden slot cannot grant local player authority through a launch URL or stale selection. */
export function claimableLocalSeat(requested: LocalSeat, roster: readonly SessionRosterSlot[]): LocalSeat {
  const slot = roster.find((slot) => slot.player === requested);
  return slot !== undefined && (!slot.claimable || slot.hidden === true) ? OBSERVER_SEAT : requested;
}

/** `?map=<id>`; null when the search names none, which draws the fallback strip instead of a map. */
export function mapIdParam(params: URLSearchParams): string | null {
  return params.get('map');
}

/** `?subMap=<id>`: the sub-map of the `?map=` map the search plays; null for its main map, and for a
 *  value no sub-map id takes. */
export function subMapIdParam(params: URLSearchParams): SubMapId | null {
  const parsed = SubMapId.safeParse(params.get(SUB_MAP_PARAM));
  return parsed.success ? parsed.data : null;
}

/** `params` playing sub-map `subMap` of its map, or its main map for null. */
export function withSubMapParam(params: URLSearchParams, subMap: string | null): URLSearchParams {
  const search = new URLSearchParams(params);
  if (subMap === null) search.delete(SUB_MAP_PARAM);
  else search.set(SUB_MAP_PARAM, subMap);
  return search;
}

/** The session a `?map=` search describes. The roster
 *  supplies each seat's authored colour, which `?colors=` then overrides; `?tribes=` names the seats
 *  played as another civilization, `?tribe=` the person's own seat's civilization unless `?tribes=`
 *  names that seat, and `?difficulty=` how hard each computer seat plays. A search naming no seed
 *  draws one. */
export function mapSession(params: URLSearchParams, roster: readonly SessionRosterSlot[]): GameSession {
  const localSeat = claimableLocalSeat(localSeatParam(params), roster);
  const options = mapOptionsParam(params);
  return {
    world: { kind: 'map', mapId: mapIdParam(params) ?? '' },
    seed: seedParam(params) ?? drawSessionSeed(),
    seats: rosterSeats(params, roster, localSeat),
    localSeat,
    rules: sessionRuleOverrides(params),
    ...(options === undefined ? {} : { options }),
    speed: floatParam(params, 'speed', DEFAULT_SESSION_SPEED),
  };
}

/** The session a `?scene=` search describes. A scene authors its own roster and seed, so the search
 *  only carries the rule overrides and the tempo. */
export function sceneSession(params: URLSearchParams, sceneId: string, seed: number): GameSession {
  return {
    world: { kind: 'scene', sceneId },
    seed,
    seats: [],
    localSeat: DEFAULT_LOCAL_PLAYER,
    rules: sessionRuleOverrides(params),
    speed: floatParam(params, 'speed', DEFAULT_SESSION_SPEED),
  };
}

/**
 * The search that launches `session`. A value equal to what an absent param parses to is left out, so
 * a menu launch carries the choices a person made and nothing else; `player` is always written,
 * because the roster it names is the point of the launch. Round-trips through {@link mapSession}.
 */
export function sessionSearch(
  session: GameSession,
  roster: readonly SessionRosterSlot[] = [],
): URLSearchParams {
  const params = new URLSearchParams();
  if (session.world.kind === 'scene') {
    params.set('scene', session.world.sceneId);
  } else {
    if (session.world.mapId !== '') params.set('map', session.world.mapId);
    params.set('player', String(session.localSeat));
    const recoloured = session.seats
      .filter((seat) => seat.color !== playerColour({ players: roster }, seat.player))
      .map((seat) => `${seat.player}:${seat.color}`);
    if (recoloured.length > 0) params.set('colors', recoloured.join(','));
    const authoredTribe = new Map(roster.map((slot) => [slot.player, slot.tribeId]));
    const retribed = session.seats.flatMap((seat) =>
      seat.tribe === undefined || seat.tribe === authoredTribe.get(seat.player)
        ? []
        : [`${seat.player}:${seat.tribe}`],
    );
    if (retribed.length > 0) params.set('tribes', retribed.join(','));
    const levels = session.seats.flatMap((seat) =>
      seat.difficulty === undefined ? [] : [`${seat.player}:${seat.difficulty}`],
    );
    if (levels.length > 0) params.set('difficulty', levels.join(','));
    // The map's own computer seats play without being named, so `?computer=` lists the person's choices only.
    const reservedMapAi = new Set(roster.filter(isReservedMapAiSeat).map((slot) => slot.player));
    const computer = session.seats
      .filter((seat) => seat.mode === 'computer' && !reservedMapAi.has(seat.player))
      .map((seat) => seat.player);
    if (computer.length > 0) params.set('computer', computer.join(','));
    const idle = session.seats
      .filter((seat) => {
        const slot = roster.find((slot) => slot.player === seat.player);
        return (
          seat.mode === 'idle' &&
          slot?.type === 'ai' &&
          slot.aiAllowed !== false &&
          !reservedMapAi.has(seat.player)
        );
      })
      .map((seat) => seat.player);
    if (idle.length > 0) params.set('idle', idle.join(','));
    const absent = session.seats.filter((seat) => seat.mode === 'absent').map((seat) => seat.player);
    if (absent.length > 0) params.set('absent', absent.join(','));
    // Only a map takes its seed from the search; a scene's is its own, so writing one would lie.
    params.set('seed', String(session.seed));
  }
  writeSessionRuleParams(params, session.rules);
  writeMapOptionsParam(params, session.options);
  if (session.speed !== DEFAULT_SESSION_SPEED) params.set('speed', String(session.speed));
  return params;
}

/** Writes the rules a session overrides as their launch params; a null rule writes none. */
export function writeSessionRuleParams(params: URLSearchParams, rules: SessionRules): void {
  const fog = rules.fog === null ? null : fogModeName(rules.fog);
  if (fog !== null) params.set('fog', fog);
  if (rules.progression !== null) {
    params.set('progression', rules.progression ? 'on' : 'off');
  }
  if (rules.needs !== null) params.set('needs', rules.needs ? 'on' : 'off');
  if (rules.weather !== null) params.set('weathermode', rules.weather);
  if (rules.dayNight !== null) params.set('daynight', rules.dayNight);
  if (rules.alliedVision !== null) params.set('alliedvision', rules.alliedVision ? 'on' : 'off');
  if (rules.peace !== null) params.set('peace', String(rules.peace));
  if (rules.storageCapacity !== null) params.set('storage', String(rules.storageCapacity));
  if (rules.papers !== null) params.set('papers', rules.papers ? 'on' : 'off');
  for (const rule of ['basicYield', 'oreYield'] as const) {
    const factor = rules[rule];
    if (factor !== null) params.set(RESOURCE_YIELD_PARAMS[rule], String(factor));
  }
  for (const rule of CUSTOM_RULE_NAMES) {
    const value = rules[rule];
    if (value !== null)
      params.set(
        CUSTOM_RULE_PARAMS[rule],
        typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value),
      );
  }
}

/** `?player=N|observer`; an unusable value falls back to the default seat. */
function localSeatParam(params: URLSearchParams): LocalSeat {
  const raw = params.get('player');
  if (raw === OBSERVER_SEAT) return raw;
  if (raw === null) return DEFAULT_LOCAL_PLAYER;
  const seat = Number.parseInt(raw, 10);
  return isValidPlayer(seat) ? seat : DEFAULT_LOCAL_PLAYER;
}

/**
 * Every seat the search puts in play: the map's roster rows, plus any seat the search names on its own.
 * A map that ships no roster still runs the `?computer=` seats it was asked for, which the roster rows alone
 * would drop.
 */
function rosterSeats(
  params: URLSearchParams,
  roster: readonly SessionRosterSlot[],
  localSeat: LocalSeat,
): readonly SessionSeat[] {
  const overrides = colorOverridesParam(params);
  const tribes = seatPairsParam(params, 'tribes', (tribe) => tribe > 0);
  const humanTribe = humanTribeParam(params);
  const difficulties = seatDifficultiesParam(params);
  const lists: SeatLists = {
    computer: new Set(seatListParam(params, 'computer').filter(isValidPlayer)),
    idle: new Set(seatListParam(params, 'idle').filter(isValidPlayer)),
    absent: new Set(seatListParam(params, 'absent').filter(isValidPlayer)),
  };
  const authored = new Map(roster.map((slot) => [slot.player, slot]));
  const players = new Set([...authored.keys(), ...lists.computer, ...lists.idle, ...overrides.keys()]);
  if (typeof localSeat === 'number') players.add(localSeat);
  return orderedSeats(
    [...players].map((player) => {
      // A seat the map never authored is a claimable one.
      const slot = authored.get(player) ?? { player, type: 'human' as const, claimable: true };
      const mode = seatMode(slot, localSeat, lists);
      const tribe = tribes.get(player) ?? (mode === 'human' ? humanTribe : undefined);
      // Only a computer seat plays at a difficulty; a stale pair for another seat is dropped.
      const difficulty = mode === 'computer' || mode === 'map-ai' ? difficulties.get(player) : undefined;
      return {
        player,
        mode,
        color: overrides.get(player) ?? playerColour({ players: roster }, player),
        ...(tribe === undefined ? {} : { tribe }),
        ...(difficulty === undefined ? {} : { difficulty }),
      };
    }),
  );
}

/** Explicit seat-control overrides carried by the launch URL. */
export interface SeatLists {
  readonly computer: ReadonlySet<number>;
  readonly idle: ReadonlySet<number>;
  readonly absent: ReadonlySet<number>;
}

/** Closed authored seats never participate. A human claim wins over mode lists; locked computer
 *  seats follow the map. An unclaimed selectable computer seat defaults to Computer. */
export function seatMode(
  slot: Pick<SessionRosterSlot, 'player' | 'type' | 'claimable' | 'aiAllowed' | 'noneAllowed' | 'hidden'>,
  localSeat: LocalSeat,
  lists: SeatLists,
): SeatMode {
  if (slot.type === 'none') return 'absent';
  if (isReservedMapAiSeat(slot)) return 'map-ai';
  if (slot.player === localSeat) return 'human';
  if (computerMayPlay(slot) && lists.computer.has(slot.player)) return 'computer';
  if (lists.idle.has(slot.player)) return 'idle';
  if (slot.noneAllowed !== false && lists.absent.has(slot.player)) return 'absent';
  return slot.type === 'ai' && slot.aiAllowed !== false ? 'computer' : 'idle';
}

/** `?tribe=<id>`: the civilization the person's seat plays, whatever seat that is; map AIs keep theirs. */
function humanTribeParam(params: URLSearchParams): number | undefined {
  const tribe = intParam(params, HUMAN_TRIBE_PARAM, NO_TRIBE);
  return isCivilizationTribe(tribe) ? tribe : undefined;
}

/** `?colors=<slot>:<colorId>,…`. Colours are bounded to the player colours the game draws, because
 *  an out-of-range id renders differently per consumer. */
function colorOverridesParam(params: URLSearchParams): ReadonlyMap<number, number> {
  return seatPairsParam(params, 'colors', (color) => color >= 0 && color < PLAYER_COLOR_COUNT);
}

/** `?difficulty=slot:level,...`: how hard each named computer seat plays. */
function seatDifficultiesParam(params: URLSearchParams): ReadonlyMap<number, ComputerDifficulty> {
  const out = new Map<number, ComputerDifficulty>();
  for (const pair of (params.get('difficulty') ?? '').split(',')) {
    const [slotRaw, level] = pair.split(':');
    const slot = Number.parseInt(slotRaw ?? '', 10);
    const difficulty = components.COMPUTER_DIFFICULTIES.find((known) => known === level);
    if (isValidPlayer(slot) && difficulty !== undefined) out.set(slot, difficulty);
  }
  return out;
}

/** A `<slot>:<value>,…` list, dropping malformed pairs and values `valid` refuses. */
function seatPairsParam(
  params: URLSearchParams,
  key: string,
  valid: (value: number) => boolean,
): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  const raw = params.get(key);
  if (raw === null) return out;
  for (const pair of raw.split(',')) {
    const [slotRaw, valueRaw] = pair.split(':');
    const slot = Number.parseInt(slotRaw ?? '', 10);
    const value = Number.parseInt(valueRaw ?? '', 10);
    if (isValidPlayer(slot) && Number.isInteger(value) && valid(value)) out.set(slot, value);
  }
  return out;
}
