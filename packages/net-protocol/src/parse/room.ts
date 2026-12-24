import type {
  CustomRuleName,
  CustomSessionRules,
  DayNightMode,
  MapOptionChoices,
  PeaceMinutes,
  ResourceYieldFactor,
  SessionRules,
  SessionWorld,
  StorageCapacityFactor,
  WeatherMode,
} from '@open-northland/lockstep';
import {
  CUSTOM_RULE_CHOICES,
  FOG_MODES,
  MAP_OPTION_COUNTER,
  MAX_LOADING_PROGRESS,
  MAX_MAP_OPTIONS,
  MAX_MAP_VERSION_LABEL_LENGTH,
  MAX_RELAY_ID_LENGTH,
  MAX_RELAY_URL_LENGTH,
  MAX_REPORTED_BUFFERED,
  MAX_REPORTED_TICK_MS,
  MAX_ROOM_ID_LENGTH,
  MAX_ROOM_NAME_LENGTH,
  MAX_SEED,
  MAX_SPEED,
  MAX_WORLD_ID_LENGTH,
  PEACE_MINUTES,
  POPULATION_LIMIT_RANGE,
  RESOURCE_YIELD_FACTORS,
  STORAGE_CAPACITY_FACTORS,
} from '../limits.js';
import type {
  CatalogMapAnnouncement,
  ClientLoad,
  DepartedSeatMode,
  DepartureCause,
  LobbySettings,
  RemoteRoom,
  RoomMapOrigin,
  RoomMapVersion,
  RoomMemberView,
  RoomSettings,
  RoomState,
  RoomSummary,
  RoomView,
} from '../messages.js';
import {
  asArray,
  asBoolean,
  asCount,
  asNonNegativeNumber,
  asOneOf,
  asPositiveNumber,
  asRecord,
  asString,
  keysOf,
} from '../untrusted.js';
import { fingerprint, parseCompatibility } from './compatibility.js';
import { parseRankedRoomSummary, parseRankedRoomView } from './ranked.js';
import { parseRoomSeatView, parseSeatIndex } from './seats.js';
import { assertNever, parseFlag, parseLine, parseNick } from './text.js';

export { parseSeatIndex };

const RELAY_URL = /^wss?:\/\/[^\s]+$/;
const RELAY_ID = /^[a-z0-9-]+$/;
const ROOM_STATES = ['lobby', 'running'] as const satisfies readonly RoomState[];

const WEATHER_MODES = keysOf<WeatherMode>({ map: true, variable: true, winter: true, off: true });
const DAY_NIGHT_MODES = keysOf<DayNightMode>({ map: true, on: true, off: true });
export const DEPARTED_SEAT_MODES = keysOf<DepartedSeatMode>({ computer: true, idle: true });
export const DEPARTURE_CAUSES = keysOf<DepartureCause>({ vote: true, left: true, loadingTimedOut: true });

export function parseRoomSettings(value: unknown, at: string): RoomSettings {
  const raw = asRecord(value, at);
  return {
    ...parseLobbySettings(raw, at),
    world: parseSessionWorld(raw.world, `${at}.world`),
    ...(raw.initialSave === undefined
      ? {}
      : { initialSave: parseInitialSave(raw.initialSave, `${at}.initialSave`) }),
    ...parseMapDelivery(raw, at),
    ...(raw.mapVersion === undefined
      ? {}
      : { mapVersion: parseRoomMapVersion(raw.mapVersion, `${at}.mapVersion`) }),
  };
}

/** A version label another player's copy names: one printable line, as long as the map format allows. */
export function parseRoomMapVersion(value: unknown, at: string): RoomMapVersion {
  const raw = asRecord(value, at);
  return {
    label: parseLine(raw.label, `${at}.label`, MAX_MAP_VERSION_LABEL_LENGTH),
    changed: asBoolean(raw.changed, `${at}.changed`),
  };
}

const MAP_ORIGINS = keysOf<RoomMapOrigin>({ mod: true, user: true, catalog: true });
/** A catalogue entry or map id: one plain ASCII token, the same rule the clients name map files by. */
const CATALOG_ID = /^[a-z0-9_-]{1,128}$/i;

function catalogId(value: unknown, at: string): string {
  if (typeof value !== 'string' || !CATALOG_ID.test(value)) throw new Error(`${at}: expected a catalogue id`);
  return value;
}

/** `mapOrigin` and `catalogMap` together: a catalogue origin names its map, and only it does. */
function parseMapDelivery(
  raw: Record<string, unknown>,
  at: string,
): Pick<RoomSettings, 'mapOrigin' | 'catalogMap'> {
  if (raw.mapOrigin === undefined) {
    if (raw.catalogMap !== undefined) throw new Error(`${at}.catalogMap: requires mapOrigin catalog`);
    return {};
  }
  const mapOrigin = asOneOf(raw.mapOrigin, MAP_ORIGINS, `${at}.mapOrigin`);
  if (mapOrigin !== 'catalog') {
    if (raw.catalogMap !== undefined) throw new Error(`${at}.catalogMap: requires mapOrigin catalog`);
    return { mapOrigin };
  }
  const map = asRecord(raw.catalogMap, `${at}.catalogMap`);
  const catalogMap: CatalogMapAnnouncement = {
    entryId: catalogId(map.entryId, `${at}.catalogMap.entryId`),
    mapId: catalogId(map.mapId, `${at}.catalogMap.mapId`),
    fingerprint: fingerprint(map.fingerprint, `${at}.catalogMap.fingerprint`),
    irVersion: asCount(map.irVersion, `${at}.catalogMap.irVersion`),
  };
  if (catalogMap.irVersion < 1) throw new Error(`${at}.catalogMap.irVersion: expected a positive version`);
  const world = asRecord(raw.world, `${at}.world`);
  if (world.kind !== 'map' || world.mapId !== catalogMap.mapId)
    throw new Error(`${at}.catalogMap.mapId: does not name the room's map`);
  return { mapOrigin, catalogMap };
}

export function parseLobbySettings(value: unknown, at: string): LobbySettings {
  const raw = asRecord(value, at);
  return {
    name: parseLine(raw.name, `${at}.name`, MAX_ROOM_NAME_LENGTH),
    seed: parseSeed(raw.seed, `${at}.seed`),
    rules: parseSessionRules(raw.rules, `${at}.rules`),
    ...(raw.options === undefined ? {} : { options: parseMapOptionChoices(raw.options, `${at}.options`) }),
    speed: asPositiveNumber(raw.speed, `${at}.speed`, MAX_SPEED),
    ...(raw.kickedSeatMode === undefined
      ? {}
      : { kickedSeatMode: asOneOf(raw.kickedSeatMode, DEPARTED_SEAT_MODES, `${at}.kickedSeatMode`) }),
  };
}

function parseSessionWorld(value: unknown, at: string): SessionWorld {
  const raw = asRecord(value, at);
  const kind = asOneOf(raw.kind, ['map', 'scene'], `${at}.kind`);
  switch (kind) {
    case 'map':
      return { kind, mapId: parseLine(raw.mapId, `${at}.mapId`, MAX_WORLD_ID_LENGTH) };
    case 'scene':
      return { kind, sceneId: parseLine(raw.sceneId, `${at}.sceneId`, MAX_WORLD_ID_LENGTH) };
    default:
      return assertNever(kind);
  }
}

function parseSeed(value: unknown, at: string): number {
  const seed = asCount(value, at);
  if (seed > MAX_SEED) throw new Error(`${at}: seed ${seed} is wider than 32 bits`);
  return seed;
}

function parseFogMode(value: unknown, at: string): number {
  const fog = asCount(value, at);
  if (!FOG_MODES.includes(fog)) throw new Error(`${at}: ${fog} is not a fog mode`);
  return fog;
}

function parseSessionRules(value: unknown, at: string): SessionRules {
  const raw = asRecord(value, at);
  return {
    fog: raw.fog === null ? null : parseFogMode(raw.fog, `${at}.fog`),
    progression: raw.progression === null ? null : asBoolean(raw.progression, `${at}.progression`),
    needs: raw.needs === null ? null : asBoolean(raw.needs, `${at}.needs`),
    weather: raw.weather === null ? null : asOneOf(raw.weather, WEATHER_MODES, `${at}.weather`),
    dayNight: raw.dayNight === null ? null : asOneOf(raw.dayNight, DAY_NIGHT_MODES, `${at}.dayNight`),
    alliedVision: raw.alliedVision === null ? null : asBoolean(raw.alliedVision, `${at}.alliedVision`),
    peace: raw.peace === null ? null : parsePeace(raw.peace, `${at}.peace`),
    storageCapacity:
      raw.storageCapacity === null
        ? null
        : parseStorageCapacity(raw.storageCapacity, `${at}.storageCapacity`),
    basicYield: raw.basicYield === null ? null : parseResourceYield(raw.basicYield, `${at}.basicYield`),
    oreYield: raw.oreYield === null ? null : parseResourceYield(raw.oreYield, `${at}.oreYield`),
    papers: raw.papers === null ? null : asBoolean(raw.papers, `${at}.papers`),
    ...parseCustomRules(raw, at),
  };
}

/** A counter id and a 32-bit value per option; which of them the map offers is the world build's to say. */
function parseMapOptionChoices(value: unknown, at: string): MapOptionChoices {
  const entries = Object.entries(asRecord(value, at));
  if (entries.length > MAX_MAP_OPTIONS) throw new Error(`${at}: more than ${MAX_MAP_OPTIONS} options`);
  return Object.fromEntries(
    entries.map(([counter, chosen]) => {
      if (!MAP_OPTION_COUNTER.test(counter))
        throw new Error(`${at}: ${JSON.stringify(counter)} is no counter`);
      if (typeof chosen !== 'number' || (chosen | 0) !== chosen)
        throw new Error(`${at}.${counter}: expected a 32-bit whole number`);
      return [counter, chosen];
    }),
  );
}

function parseCustomRules(raw: Record<string, unknown>, at: string): CustomSessionRules {
  const read = <K extends CustomRuleName>(rule: K): CustomSessionRules[K] => {
    const value = raw[rule];
    if (!offersCustomRule(rule, value)) throw new Error(`${at}.${rule}: ${String(value)} is not offered`);
    return value;
  };
  return {
    aiDamage: read('aiDamage'),
    playerDamage: read('playerDamage'),
    buildingCost: read('buildingCost'),
    buildingHitpoints: read('buildingHitpoints'),
    aiHitpoints: read('aiHitpoints'),
    playerHitpoints: read('playerHitpoints'),
    needsRate: read('needsRate'),
    workSlowdown: read('workSlowdown'),
    populationLimit: read('populationLimit'),
    learningSlowdown: read('learningSlowdown'),
    productionCost: read('productionCost'),
    childFood: read('childFood'),
    childGrowth: read('childGrowth'),
    aiLoot: read('aiLoot'),
    playerLoot: read('playerLoot'),
  };
}

/** Null, the standard game, or a value the session descriptor offers for `rule`. */
function offersCustomRule<K extends CustomRuleName>(rule: K, value: unknown): value is CustomSessionRules[K] {
  if (value === null) return true;
  if (rule === 'aiLoot' || rule === 'playerLoot') return value === false;
  if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  if (rule === 'populationLimit')
    return value >= POPULATION_LIMIT_RANGE.least && value <= POPULATION_LIMIT_RANGE.most;
  return CUSTOM_RULE_CHOICES[
    rule as Exclude<CustomRuleName, 'populationLimit' | 'aiLoot' | 'playerLoot'>
  ].includes(value);
}

function parseResourceYield(value: unknown, at: string): ResourceYieldFactor {
  const factor = RESOURCE_YIELD_FACTORS.find((known) => known === value);
  if (factor === undefined) throw new Error(`${at}: ${String(value)} is not a yield factor`);
  return factor;
}

function parseStorageCapacity(value: unknown, at: string): StorageCapacityFactor {
  const factor = STORAGE_CAPACITY_FACTORS.find((known) => known === value);
  if (factor === undefined) throw new Error(`${at}: ${String(value)} is not a storage factor`);
  return factor;
}

export function parsePeace(value: unknown, at: string): PeaceMinutes {
  const minutes = PEACE_MINUTES.find((known) => known === value);
  if (minutes === undefined) throw new Error(`${at}: ${String(value)} is not a peace length`);
  return minutes;
}

export function parseRoomView(value: unknown, at: string): RoomView {
  const raw = asRecord(value, at);
  return {
    id: asString(raw.id, `${at}.id`, MAX_ROOM_ID_LENGTH),
    state: asOneOf(raw.state, ROOM_STATES, `${at}.state`),
    creator: parseNick(raw.creator, `${at}.creator`),
    settings: parseRoomSettings(raw.settings, `${at}.settings`),
    mapRevision: asCount(raw.mapRevision, `${at}.mapRevision`),
    locked: asBoolean(raw.locked, `${at}.locked`),
    seats: asArray(raw.seats, `${at}.seats`).map((seat, i) => parseRoomSeatView(seat, `${at}.seats[${i}]`)),
    members: asArray(raw.members, `${at}.members`).map((member, i) =>
      parseRoomMemberView(member, `${at}.members[${i}]`),
    ),
    ...(raw.ranked === undefined ? {} : { ranked: parseRankedRoomView(raw.ranked, `${at}.ranked`) }),
  };
}

function parseRoomMemberView(value: unknown, at: string): RoomMemberView {
  const raw = asRecord(value, at);
  return {
    nick: parseNick(raw.nick, `${at}.nick`),
    ...parseFlag(raw, `${at}.flag`),
    seat: raw.seat === null ? null : parseSeatIndex(raw.seat, `${at}.seat`),
    connected: asBoolean(raw.connected, `${at}.connected`),
    compatibility: parseCompatibility(raw.compatibility, `${at}.compatibility`),
    load: raw.load === null ? null : parseClientLoad(raw.load, `${at}.load`),
    loading: raw.loading === null ? null : parseLoadingProgress(raw.loading, `${at}.loading`),
    roundTripMs: raw.roundTripMs === null ? null : asNonNegativeNumber(raw.roundTripMs, `${at}.roundTripMs`),
    delayTicks: raw.delayTicks === null ? null : asCount(raw.delayTicks, `${at}.delayTicks`),
    behindTicks: asCount(raw.behindTicks, `${at}.behindTicks`),
  };
}

export function parseLoadingProgress(value: unknown, at: string): number {
  return atMost(asCount(value, at), MAX_LOADING_PROGRESS, at);
}

export function parseClientLoad(value: unknown, at: string): ClientLoad {
  const raw = asRecord(value, at);
  return {
    tickMs: atMost(asNonNegativeNumber(raw.tickMs, `${at}.tickMs`), MAX_REPORTED_TICK_MS, `${at}.tickMs`),
    buffered: atMost(asCount(raw.buffered, `${at}.buffered`), MAX_REPORTED_BUFFERED, `${at}.buffered`),
  };
}

function atMost(value: number, max: number, at: string): number {
  if (value > max) throw new Error(`${at}: ${value} is above ${max}`);
  return value;
}

export function parseRoomSummary(value: unknown, at: string): RoomSummary {
  const raw = asRecord(value, at);
  return {
    id: asString(raw.id, `${at}.id`, MAX_ROOM_ID_LENGTH),
    name: parseLine(raw.name, `${at}.name`, MAX_ROOM_NAME_LENGTH),
    state: asOneOf(raw.state, ROOM_STATES, `${at}.state`),
    members: asArray(raw.members, `${at}.members`).map((nick, i) => parseNick(nick, `${at}.members[${i}]`)),
    seats: asCount(raw.seats, `${at}.seats`),
    world: parseSessionWorld(raw.world, `${at}.world`),
    locked: asBoolean(raw.locked, `${at}.locked`),
    playedMs: raw.playedMs === null ? null : asNonNegativeNumber(raw.playedMs, `${at}.playedMs`),
    ...(raw.ranked === undefined ? {} : { ranked: parseRankedRoomSummary(raw.ranked, `${at}.ranked`) }),
  };
}

/** The short name of an official relay, such as `eu`. */
export function parseRelayId(value: unknown, at: string): string {
  const id = asString(value, at, MAX_RELAY_ID_LENGTH);
  if (!RELAY_ID.test(id)) throw new Error(`${at}: expected lower-case letters, digits and hyphens`);
  return id;
}

/** A room of another relay, joined at `url`: a WebSocket address and nothing else. */
export function parseRemoteRoom(value: unknown, at: string): RemoteRoom {
  const raw = asRecord(value, at);
  const url = asString(raw.url, `${at}.url`, MAX_RELAY_URL_LENGTH);
  if (!RELAY_URL.test(url)) throw new Error(`${at}.url: expected a ws:// or wss:// address`);
  return {
    relay: parseRelayId(raw.relay, `${at}.relay`),
    url,
    room: parseRoomSummary(raw.room, `${at}.room`),
  };
}

/** A saved start stands past tick 0, where a freshly built world would be indistinguishable. */
function parseInitialSave(value: unknown, at: string) {
  const raw = asRecord(value, at);
  const tick = asCount(raw.tick, `${at}.tick`);
  if (tick < 1) throw new Error(`${at}.tick: a save stands at tick 1 or later`);
  return { fingerprint: fingerprint(raw.fingerprint, `${at}.fingerprint`), tick };
}
