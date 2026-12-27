import {
  MAX_CHAT_LENGTH,
  MAX_ROOM_ID_LENGTH,
  MAX_ROOM_NAME_LENGTH,
  MAX_ROOM_PASSWORD_LENGTH,
  MAX_SPEED,
} from '../limits.js';
import type { ClientMessage, ClientMessageKind } from '../messages.js';
import { ROOM_MAP_FIELDS } from '../settings.js';
import { asBoolean, asCount, asOneOf, asPositiveNumber, asRecord, asString, keysOf } from '../untrusted.js';
import { fingerprint, parseCompatibility } from './compatibility.js';
import {
  parseChosenNations,
  parseDuelEnd,
  parseRankedMapChoice,
  parseRankedMaps,
  parseSpeed,
  parseTicket,
} from './ranked.js';
import { parseResponsivenessMode } from './responsiveness.js';
import { parseClientLoad, parseLoadingProgress, parseLobbySettings, parseRoomSettings } from './room.js';
import {
  COMPUTER_DIFFICULTIES,
  parseSeatIndex,
  parseSeatSetups,
  parseTribe,
  VACANT_SEAT_MODES,
} from './seats.js';
import { parseSignalNode, parseSignalSeats } from './signal.js';
import { assertNever, asTimestamp, parseFlag, parseLine, parseNick, parseToken } from './text.js';
import { BLOB_TYPES, parseBlobBytes, parseDigest, parseStateHash, parseWireEnvelope } from './wire.js';

export const CLIENT_KINDS = keysOf<ClientMessageKind>({
  hello: true,
  listRooms: true,
  requestInitialSave: true,
  requestMap: true,
  createRoom: true,
  createRankedRoom: true,
  changeMap: true,
  joinRoom: true,
  leaveRoom: true,
  claimSeat: true,
  setSeat: true,
  moveMember: true,
  banMember: true,
  setReady: true,
  setSettings: true,
  setCompatibility: true,
  start: true,
  setNations: true,
  setRankedRules: true,
  veto: true,
  rankedSetup: true,
  resign: true,
  claimWin: true,
  keepWaiting: true,
  loaded: true,
  loading: true,
  saveOrders: true,
  ack: true,
  finish: true,
  command: true,
  clock: true,
  responsiveness: true,
  kick: true,
  blob: true,
  chat: true,
  signal: true,
  hallChat: true,
  pong: true,
});

/** The client kind a raw message claims, for naming what was refused; null when it claims none. */
export function clientMessageKind(value: unknown): ClientMessageKind | null {
  if (typeof value !== 'object' || value === null) return null;
  const kind = (value as { kind?: unknown }).kind;
  return CLIENT_KINDS.find((known) => known === kind) ?? null;
}

export function parseClientMessage(value: unknown): ClientMessage {
  const raw = asRecord(value, 'message');
  const kind = asOneOf(raw.kind, CLIENT_KINDS, 'message.kind');
  switch (kind) {
    case 'hello':
      return {
        kind,
        protocol: asCount(raw.protocol, 'hello.protocol'),
        token: parseToken(raw.token, 'hello.token'),
        nick: parseNick(raw.nick, 'hello.nick'),
        // A flag or a ticket this version cannot read is left out: hello must parse for any version.
        ...readable(() => parseFlag(raw, 'hello.flag')),
        ...readable(() =>
          raw.ticket === undefined ? {} : { ticket: parseTicket(raw.ticket, 'hello.ticket') },
        ),
      };
    case 'requestInitialSave':
    case 'requestMap':
    case 'listRooms':
    case 'leaveRoom':
    case 'start':
    case 'resign':
    case 'claimWin':
    case 'keepWaiting':
      return { kind };
    case 'createRoom':
      return {
        kind,
        settings: parseRoomSettings(raw.settings, 'createRoom.settings'),
        seats: parseSeatSetups(raw.seats, 'createRoom.seats'),
        ...parsePassword(raw, 'createRoom.password'),
      };
    case 'createRankedRoom':
      return {
        kind,
        name: parseLine(raw.name, 'createRankedRoom.name', MAX_ROOM_NAME_LENGTH),
        ticket: parseTicket(raw.ticket, 'createRankedRoom.ticket'),
        ...parsePassword(raw, 'createRankedRoom.password'),
      };
    case 'changeMap':
      return {
        kind,
        settings: parseRoomSettings(raw.settings, 'changeMap.settings'),
        seats: parseSeatSetups(raw.seats, 'changeMap.seats'),
      };
    case 'joinRoom':
      return {
        kind,
        roomId: asString(raw.roomId, 'joinRoom.roomId', MAX_ROOM_ID_LENGTH),
        ...parsePassword(raw, 'joinRoom.password'),
        ...(raw.ticket === undefined ? {} : { ticket: parseTicket(raw.ticket, 'joinRoom.ticket') }),
      };
    case 'setNations':
      return { kind, nations: parseChosenNations(raw.nations, 'setNations.nations') };
    case 'setRankedRules':
      return {
        kind,
        ...(raw.choice === undefined
          ? {}
          : { choice: parseRankedMapChoice(raw.choice, 'setRankedRules.choice') }),
        ...(raw.speed === undefined ? {} : { speed: parseSpeed(raw.speed, 'setRankedRules.speed') }),
      };
    case 'veto':
      return { kind, maps: parseRankedMaps(raw.maps, 'veto.maps') };
    case 'rankedSetup':
      return {
        kind,
        mapRevision: asCount(raw.mapRevision, 'rankedSetup.mapRevision'),
        settings: parseRoomSettings(raw.settings, 'rankedSetup.settings'),
        seats: parseSeatSetups(raw.seats, 'rankedSetup.seats'),
      };
    case 'claimSeat':
      return { kind, player: raw.player === null ? null : parseSeatIndex(raw.player, 'claimSeat.player') };
    case 'moveMember':
      return {
        kind,
        nick: parseNick(raw.nick, 'moveMember.nick'),
        player: raw.player === null ? null : parseSeatIndex(raw.player, 'moveMember.player'),
      };
    case 'banMember':
      return { kind, nick: parseNick(raw.nick, 'banMember.nick') };
    case 'setSeat':
      return {
        kind,
        player: parseSeatIndex(raw.player, 'setSeat.player'),
        ...(raw.mode !== undefined ? { mode: asOneOf(raw.mode, VACANT_SEAT_MODES, 'setSeat.mode') } : {}),
        ...(raw.color !== undefined ? { color: asCount(raw.color, 'setSeat.color') } : {}),
        ...(raw.tribe !== undefined ? { tribe: parseTribe(raw.tribe, 'setSeat.tribe') } : {}),
        ...(raw.difficulty !== undefined
          ? { difficulty: asOneOf(raw.difficulty, COMPUTER_DIFFICULTIES, 'setSeat.difficulty') }
          : {}),
      };
    case 'setSettings':
      if (ROOM_MAP_FIELDS.some((key) => asRecord(raw.settings, 'setSettings.settings')[key] !== undefined))
        throw new Error(`setSettings: the room ${ROOM_MAP_FIELDS.join(', ')} change only with changeMap`);
      return { kind, settings: parseLobbySettings(raw.settings, 'setSettings.settings') };
    case 'setCompatibility':
      return {
        kind,
        compatibility: parseCompatibility(raw.compatibility, 'setCompatibility.compatibility'),
        mapRevision: asCount(raw.mapRevision, 'setCompatibility.mapRevision'),
      };
    case 'setReady':
      return {
        kind,
        ready: asBoolean(raw.ready, 'setReady.ready'),
        ...(raw.rulesRevision === undefined
          ? {}
          : { rulesRevision: asCount(raw.rulesRevision, 'setReady.rulesRevision') }),
      };
    case 'saveOrders':
      return {
        kind,
        id: asCount(raw.id, 'saveOrders.id'),
        tick: asCount(raw.tick, 'saveOrders.tick'),
        world: asCount(raw.world, 'saveOrders.world'),
      };
    case 'loaded':
      if (raw.tick === null) return { kind, tick: null };
      return {
        kind,
        tick: asCount(raw.tick, 'loaded.tick'),
        world: asCount(raw.world, 'loaded.world'),
        ...(raw.fingerprint === undefined
          ? {}
          : { fingerprint: fingerprint(raw.fingerprint, 'loaded.fingerprint') }),
      };
    case 'loading':
      return { kind, progress: parseLoadingProgress(raw.progress, 'loading.progress') };
    case 'finish': {
      const hash = parseStateHash(raw.hash, 'finish.hash');
      return {
        kind,
        tick: asCount(raw.tick, 'finish.tick'),
        hash,
        world: asCount(raw.world, 'finish.world'),
        ...(raw.duel === undefined ? {} : { duel: parseDuelEnd(raw.duel, 'finish.duel') }),
      };
    }
    case 'ack':
      return {
        kind,
        tick: asCount(raw.tick, 'ack.tick'),
        digest: parseDigest(raw.digest, 'ack.digest'),
        world: asCount(raw.world, 'ack.world'),
        load: parseClientLoad(raw.load, 'ack.load'),
      };
    case 'command':
      return {
        kind,
        envelope: parseWireEnvelope(raw.envelope, 'command.envelope'),
        fromTick: asCount(raw.fromTick, 'command.fromTick'),
      };
    case 'responsiveness':
      return { kind, mode: parseResponsivenessMode(raw.mode) };
    case 'clock': {
      if (raw.speed === undefined && raw.paused === undefined) {
        throw new Error('clock: names neither a speed nor a pause state');
      }
      return {
        kind,
        ...(raw.speed !== undefined ? { speed: asPositiveNumber(raw.speed, 'clock.speed', MAX_SPEED) } : {}),
        ...(raw.paused !== undefined ? { paused: asBoolean(raw.paused, 'clock.paused') } : {}),
      };
    }
    case 'kick':
      return {
        kind,
        player: parseSeatIndex(raw.player, 'kick.player'),
        yes: asBoolean(raw.yes, 'kick.yes'),
      };
    case 'blob': {
      const type = asOneOf(raw.type, BLOB_TYPES, 'blob.type');
      const tick = raw.tick === null ? null : asCount(raw.tick, 'blob.tick');
      if (type !== 'map' && tick === null) throw new Error(`blob.tick: a ${type} names its tick`);
      const payload = {
        kind,
        to: raw.to === null ? null : parseNick(raw.to, 'blob.to'),
        tick,
        bytes: parseBlobBytes(raw.bytes, 'blob.bytes'),
      };
      switch (type) {
        case 'snapshot':
          return { ...payload, type, world: asCount(raw.world, 'blob.world') };
        case 'map':
          return { ...payload, type, mapRevision: asCount(raw.mapRevision, 'blob.mapRevision') };
        default:
          return { ...payload, type };
      }
    }
    case 'chat':
    case 'hallChat':
      return { kind, text: parseLine(raw.text, `${kind}.text`, MAX_CHAT_LENGTH) };
    case 'signal':
      return {
        kind,
        at: parseSignalNode(raw.at, 'signal.at'),
        to: parseSignalSeats(raw.to, 'signal.to'),
      };
    case 'pong':
      return { kind, t: asTimestamp(raw.t, 'pong.t') };
    default:
      return assertNever(kind);
  }
}

/** `raw.password` when it is there: one printable line, left out for none. */
function parsePassword(raw: Readonly<Record<string, unknown>>, at: string): { readonly password?: string } {
  return raw.password === undefined
    ? {}
    : { password: parseLine(raw.password, at, MAX_ROOM_PASSWORD_LENGTH) };
}

function readable<Fields>(parse: () => Fields): Fields | Record<string, never> {
  try {
    return parse();
  } catch {
    return {};
  }
}
