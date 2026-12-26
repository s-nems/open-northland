import { components } from '@open-northland/sim';
import { type CustomSessionRules, parseCustomRules, STANDARD_CUSTOM_RULES } from './custom-rules.js';
import { type InitialSaveIdentity, parseInitialSaveIdentity } from './initial-save.js';
import { type MapOptionChoices, parseMapOptionChoices } from './map-options.js';

const { COMPUTER_DIFFICULTIES, DUEL_SEATS, isValidPlayer, isFogMode, MAX_STORAGE_CAPACITY_FACTOR } =
  components;

/** How hard a computer seat plays; the sim's own difficulty ids. */
export type ComputerDifficulty = (typeof COMPUTER_DIFFICULTIES)[number];

/** What a roster seat does for a whole session: `human` is played by a person, `computer` by the autonomous computer
 *  player, `map-ai` follows the map’s AI configuration, and `idle` sits out. `absent` also sits out;
 *  a fresh world places none of the seat's
 *  authored settlers, buildings, walls, animals or signposts, and the match does not count it. */
export type SeatMode = 'human' | 'map-ai' | 'computer' | 'idle' | 'absent';

export const SEAT_MODES = [
  'human',
  'map-ai',
  'computer',
  'idle',
  'absent',
] as const satisfies readonly SeatMode[];

/** One roster seat as the session runs it. */
export interface SessionSeat {
  readonly player: number;
  readonly mode: SeatMode;
  /** Team colour id, the map's authored colour unless the roster recoloured the seat. */
  readonly color: number;
  /** The civilization the lobby chose for the seat; absent keeps the map's roster tribe. */
  readonly tribe?: number;
  /** How hard a computer-controlled seat plays; absent plays the full strategy, `hard`. */
  readonly difficulty?: ComputerDifficulty;
}

/** The spectator choice: watches the whole map and issues no command. */
export const OBSERVER_SEAT = 'observer';

export type LocalSeat = number | typeof OBSERVER_SEAT;

/** The world a session plays on; an empty `mapId` is the fallback strip a boot without a map draws. */
export type SessionWorld =
  { readonly kind: 'map'; readonly mapId: string } | { readonly kind: 'scene'; readonly sceneId: string };

/** How a match's weather is drawn: `map` shows only what the map authors, `variable` adds the game's
 *  own occasional weather, `winter` plays a snowy game and `off` draws none, the map's included.
 *  Presentation only; the sim never reads it. */
export type WeatherMode = 'map' | 'variable' | 'winter' | 'off';

export const WEATHER_MODES = ['map', 'variable', 'winter', 'off'] as const satisfies readonly WeatherMode[];

/** The weather mode a session with no choice of its own plays. */
export const DEFAULT_WEATHER_MODE: WeatherMode = 'map';

/** How a match's day and night are drawn: `map` keeps what the map's script does, `on` runs the game's
 *  own cycle on a map without one, and `off` holds a scripted cycle at daylight. Presentation only; the
 *  sim never reads it. */
export type DayNightMode = 'map' | 'on' | 'off';

export const DAY_NIGHT_MODES = ['map', 'on', 'off'] as const satisfies readonly DayNightMode[];

/** The day and night mode a session with no choice of its own plays. */
export const DEFAULT_DAY_NIGHT_MODE: DayNightMode = 'map';

/** The lengths of a lobby peace a session may choose, in minutes of match time. */
export const PEACE_MINUTES = [30, 45, 60, 75, 90, 120, 180] as const;

export type PeaceMinutes = (typeof PEACE_MINUTES)[number];

/** The storage capacity factors a session may choose beyond the content's own sizes (`setStorageCapacity`). */
export const STORAGE_CAPACITY_FACTORS = [2, 3, 5, MAX_STORAGE_CAPACITY_FACTOR] as const;

export type StorageCapacityFactor = (typeof STORAGE_CAPACITY_FACTORS)[number];

/** The largest factor a session may multiply the stock of map-placed resources by. */
const MAX_RESOURCE_YIELD_FACTOR = 10;

/** The factors a session may multiply the stock of map-placed resources by, beyond their authored amounts. */
export const RESOURCE_YIELD_FACTORS = [2, 3, 5, MAX_RESOURCE_YIELD_FACTOR] as const;

export type ResourceYieldFactor = (typeof RESOURCE_YIELD_FACTORS)[number];

/** The world rules the session overrides; null keeps whatever the world set for itself, and for a custom
 *  rule plays the standard game. */
export interface SessionRules extends CustomSessionRules {
  /** A `FOG_MODE` id. */
  readonly fog: number | null;
  /** Sets `ProgressionRules.professionProgressionEnabled`, which defines its reach. */
  readonly progression: boolean | null;
  /** Sets `WorldRules.needsEnabled`, which defines what the rule covers. */
  readonly needs: boolean | null;
  /** Null plays {@link DEFAULT_WEATHER_MODE}. */
  readonly weather: WeatherMode | null;
  /** Null plays {@link DEFAULT_DAY_NIGHT_MODE}. */
  readonly dayNight: DayNightMode | null;
  /** Sets `AlliedVisionRules.enabled`, which defines who shares a fog mask. */
  readonly alliedVision: boolean | null;
  /** How long the lobby seats keep a peace from the match start (`setPeaceTime`); null opens none. */
  readonly peace: PeaceMinutes | null;
  /** What the storage buildings' slots are multiplied by (`setStorageCapacity`); null keeps the world's. */
  readonly storageCapacity: StorageCapacityFactor | null;
  /** What the map-placed wood, mushrooms, clay and stone start with, times their authored amount; null
   *  keeps that amount. Read when the world is built. */
  readonly basicYield: ResourceYieldFactor | null;
  /** The same for the map-placed iron and gold. */
  readonly oreYield: ResourceYieldFactor | null;
  /** Sets `PaperRules.enabled`; null keeps papers, as every world allows them. */
  readonly papers: boolean | null;
}

/** Rules that override nothing: the world plays every rule it set for itself. */
export const NO_RULE_OVERRIDES: SessionRules = Object.freeze({
  fog: null,
  progression: null,
  needs: null,
  weather: null,
  dayNight: null,
  alliedVision: null,
  peace: null,
  storageCapacity: null,
  basicYield: null,
  oreYield: null,
  papers: null,
  ...STANDARD_CUSTOM_RULES,
});

/**
 * One serializable description of what is being played: enough for any client to assemble the same
 * world from the same content, and nothing the world identity already pins.
 *
 * Every field but {@link localSeat} is shared by every client of the session; that one is this
 * client's own view of the roster.
 */
export interface GameSession {
  readonly initialSave?: InitialSaveIdentity;
  readonly kickedSeatMode?: 'computer' | 'idle';
  readonly world: SessionWorld;
  readonly seed: number;
  /** See {@link orderedSeats}. Empty for a world that raises no seats of its own. */
  readonly seats: readonly SessionSeat[];
  readonly localSeat: LocalSeat;
  readonly rules: SessionRules;
  /** What was picked of the map's own options; absent for a map without any. */
  readonly options?: MapOptionChoices;
  /** Wall-clock multiplier the session starts at. */
  readonly speed: number;
  /** The match is a duel of the session's two human seats ({@link isDuelRoster}): it counts them alone,
   *  and the first verdict of either decides both. */
  readonly duel?: true;
}

/** The seat a session falls back to: the one a spectator still needs for fog perspective and placement
 *  ownership, and the one a search that names no seat plays. */
export const DEFAULT_LOCAL_PLAYER = 0;

export function localPlayerOf(session: GameSession): number {
  return typeof session.localSeat === 'number' ? session.localSeat : DEFAULT_LOCAL_PLAYER;
}

/** True while the local client watches rather than plays: no fog perspective, every seat pickable,
 *  no command. */
export function isSpectator(session: GameSession): boolean {
  return session.localSeat === OBSERVER_SEAT;
}

export function machineSeatsOf(session: GameSession): number[] {
  return session.seats
    .filter((seat) => seat.mode === 'computer' || seat.mode === 'map-ai')
    .map((seat) => seat.player);
}

/** Every seat a person plays, on whichever client. */
export function humanSeatsOf(session: GameSession): number[] {
  return seatsInMode(session, 'human');
}

/** Whether `seats` can play a duel: exactly two of them are people's. */
export function isDuelRoster(seats: readonly SessionSeat[]): boolean {
  return seats.filter((seat) => seat.mode === 'human').length === DUEL_SEATS;
}

/** Seats a fresh world leaves empty of their authored placements. */
export function absentSeatsOf(session: GameSession): number[] {
  return seatsInMode(session, 'absent');
}

function seatsInMode(session: GameSession, mode: SeatMode): number[] {
  return session.seats.filter((seat) => seat.mode === mode).map((seat) => seat.player);
}

/** Seat to team colour; a seat outside the roster keeps its slot id as its colour. */
export function seatColourOf(session: GameSession): (player: number) => number {
  if (session.seats.length === 0) return (player) => player;
  const bySeat = new Map(session.seats.map((seat) => [seat.player, seat.color]));
  return (player) => bySeat.get(player) ?? player;
}

/** Seats in the one order world assembly follows, so two clients holding the same roster enqueue its
 *  setup in the same sequence however they learnt it. */
export function orderedSeats(seats: readonly SessionSeat[]): readonly SessionSeat[] {
  return [...seats].sort((a, b) => a.player - b.player);
}

/**
 * Read a session back from broadcast or stored JSON. Every field is checked, because the sender is
 * another client and a malformed roster would assemble a different world without saying so.
 */
export function parseGameSession(value: unknown): GameSession {
  const raw = asRecord(value, 'session');
  const seats = parseSeats(raw.seats);
  return {
    world: parseWorld(raw.world),
    seed: parseSeed(raw.seed),
    seats,
    localSeat: parseLocalSeat(raw.localSeat, seats),
    rules: parseRules(raw.rules),
    ...(raw.options === undefined ? {} : { options: parseMapOptionChoices(raw.options, 'session.options') }),
    speed: positive(raw.speed, 'speed'),
    ...(raw.initialSave === undefined ? {} : { initialSave: parseInitialSaveIdentity(raw.initialSave) }),
    ...(raw.kickedSeatMode === undefined ? {} : { kickedSeatMode: parseKickedSeatMode(raw.kickedSeatMode) }),
    ...(raw.duel === undefined ? {} : { duel: parseDuel(raw.duel, seats) }),
  };
}

function parseDuel(value: unknown, seats: readonly SessionSeat[]): true {
  if (value !== true) throw new Error('session.duel must be true or absent');
  if (!isDuelRoster(seats)) throw new Error('session.duel needs exactly two human seats');
  return true;
}

function parseWorld(value: unknown): SessionWorld {
  const raw = asRecord(value, 'world');
  if (raw.kind === 'map') {
    return { kind: 'map', mapId: raw.mapId === '' ? '' : worldId(raw.mapId, 'world.mapId') };
  }
  if (raw.kind === 'scene') return { kind: 'scene', sceneId: worldId(raw.sceneId, 'world.sceneId') };
  throw new Error(`session.world.kind must be 'map' or 'scene', got ${JSON.stringify(raw.kind)}`);
}

/** The sim seeds its generator with 32 bits; a wider seed would name the same world as another. */
const MAX_SEED = 0xffff_ffff;

function parseSeed(value: unknown): number {
  const seed = integer(value, 'seed');
  if (seed < 0 || seed > MAX_SEED) throw new Error(`session seed ${seed} is not a 32-bit value`);
  return seed;
}

/** Control, invisible and direction-changing characters. Not one that this runtime's Unicode does not know: whoever
 *  wrote it may have a newer one. */
export const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Noncharacter_Code_Point}]/u;

/** A world id names a file or a registered scene: one line of printable text. */
function worldId(value: unknown, at: string): string {
  const id = text(value, at);
  if (id.length === 0 || UNPRINTABLE.test(id)) throw new Error(`${at} must be one printable line`);
  return id;
}

function parseSeats(value: unknown): readonly SessionSeat[] {
  if (!Array.isArray(value)) throw new Error('session.seats must be an array');
  const seats: SessionSeat[] = [];
  let last = -1;
  for (const entry of value) {
    const raw = asRecord(entry, 'seat');
    const player = integer(raw.player, 'seat.player');
    if (!isValidPlayer(player)) throw new Error(`session seat ${player} is not a player slot`);
    if (player <= last) throw new Error(`session seat ${player} is out of ascending order`);
    last = player;
    const color = integer(raw.color, 'seat.color');
    // The palette's own bound belongs to the content layer; a negative id has no reading anywhere.
    if (color < 0) throw new Error(`session seat ${player} has a negative colour`);
    const tribe = raw.tribe === undefined ? undefined : integer(raw.tribe, 'seat.tribe');
    // Which ids are civilizations is the content's to say; a non-positive id has no reading anywhere.
    if (tribe !== undefined && tribe <= 0) throw new Error(`session seat ${player} has tribe ${tribe}`);
    const mode = parseSeatMode(raw.mode);
    const difficulty = raw.difficulty === undefined ? undefined : parseDifficulty(raw.difficulty);
    if (difficulty !== undefined && mode !== 'computer' && mode !== 'map-ai')
      throw new Error(`session seat ${player} has a difficulty but no computer player`);
    seats.push({
      player,
      mode,
      color,
      ...(tribe === undefined ? {} : { tribe }),
      ...(difficulty === undefined ? {} : { difficulty }),
    });
  }
  return seats;
}

function parseSeatMode(value: unknown): SeatMode {
  const mode = SEAT_MODES.find((known) => known === value);
  if (mode === undefined) throw new Error(`unknown seat mode ${JSON.stringify(value)}`);
  return mode;
}

function parseDifficulty(value: unknown): ComputerDifficulty {
  const difficulty = COMPUTER_DIFFICULTIES.find((known) => known === value);
  if (difficulty === undefined) throw new Error(`unknown computer difficulty ${JSON.stringify(value)}`);
  return difficulty;
}

function parseLocalSeat(value: unknown, seats: readonly SessionSeat[]): LocalSeat {
  if (value === OBSERVER_SEAT) return value;
  const player = integer(value, 'localSeat');
  if (!isValidPlayer(player)) throw new Error(`session localSeat ${player} is not a player slot`);
  if (seats.length > 0 && !seats.some((seat) => seat.player === player)) {
    throw new Error(`session localSeat ${player} is not in the roster`);
  }
  return player;
}

function parseRules(value: unknown): SessionRules {
  const raw = asRecord(value, 'rules');
  return {
    fog: parseFog(raw.fog),
    progression: nullableBoolean(raw.progression, 'rules.progression'),
    needs: nullableBoolean(raw.needs, 'rules.needs'),
    weather: parseWeather(raw.weather),
    dayNight: parseDayNight(raw.dayNight),
    alliedVision: nullableBoolean(raw.alliedVision, 'rules.alliedVision'),
    peace: parsePeace(raw.peace),
    storageCapacity: parseStorageCapacity(raw.storageCapacity),
    basicYield: parseResourceYield(raw.basicYield, 'basicYield'),
    oreYield: parseResourceYield(raw.oreYield, 'oreYield'),
    papers: nullableBoolean(raw.papers, 'rules.papers'),
    ...parseCustomRules(raw),
  };
}

function parseResourceYield(value: unknown, field: string): ResourceYieldFactor | null {
  if (value === null) return null;
  const factor = RESOURCE_YIELD_FACTORS.find((known) => known === value);
  if (factor === undefined) throw new Error(`rules.${field} must name a yield factor or be null`);
  return factor;
}

function parseStorageCapacity(value: unknown): StorageCapacityFactor | null {
  if (value === null) return null;
  const factor = STORAGE_CAPACITY_FACTORS.find((known) => known === value);
  if (factor === undefined) throw new Error('rules.storageCapacity must name a storage factor or be null');
  return factor;
}

function parsePeace(value: unknown): PeaceMinutes | null {
  if (value === null) return null;
  const minutes = PEACE_MINUTES.find((known) => known === value);
  if (minutes === undefined) throw new Error('rules.peace must name a peace length or be null');
  return minutes;
}

function parseWeather(value: unknown): WeatherMode | null {
  if (value === null) return null;
  const mode = WEATHER_MODES.find((known) => known === value);
  if (mode === undefined) throw new Error('rules.weather must name a weather mode or be null');
  return mode;
}

function parseDayNight(value: unknown): DayNightMode | null {
  if (value === null) return null;
  const mode = DAY_NIGHT_MODES.find((known) => known === value);
  if (mode === undefined) throw new Error('rules.dayNight must name a day and night mode or be null');
  return mode;
}

function parseFog(value: unknown): number | null {
  if (value === null) return null;
  const fog = integer(value, 'rules.fog');
  if (!isFogMode(fog)) throw new Error('rules.fog must name a fog mode');
  return fog;
}

function asRecord(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${at} must be an object`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, at: string): string {
  if (typeof value !== 'string') throw new Error(`${at} must be a string`);
  return value;
}

function integer(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`${at} must be an integer, got ${JSON.stringify(value)}`);
  }
  return value;
}

function positive(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${at} must be a positive number, got ${JSON.stringify(value)}`);
  }
  return value;
}

function nullableBoolean(value: unknown, at: string): boolean | null {
  if (value === null || typeof value === 'boolean') return value;
  throw new Error(`${at} must be a boolean or null`);
}

function parseKickedSeatMode(value: unknown): 'computer' | 'idle' {
  if (value !== 'computer' && value !== 'idle') throw new Error('kickedSeatMode must be computer or idle');
  return value;
}
