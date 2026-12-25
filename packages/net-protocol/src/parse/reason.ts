import type { CompatibilityIssue } from '../compatibility.js';
import {
  MAX_CLIENT_VERSION_LENGTH,
  MAX_REASON_LENGTH,
  MAX_RELAY_BUILD_LENGTH,
  MAX_WORLD_ID_LENGTH,
} from '../limits.js';
import type { VacantSeatMode } from '../messages.js';
import type { ClosingCode, RelayReason, RelayReasonCode } from '../reasons.js';
import { asCount, asOneOf, asRecord, asString, keysOf } from '../untrusted.js';
import { parseSeatIndex, VACANT_SEAT_MODES } from './seats.js';
import { assertNever, parseLine, parseNick } from './text.js';

type ParamKind =
  | 'count'
  | 'seat'
  | 'nick'
  | 'detail'
  | 'mapId'
  | 'seatMode'
  | 'compatibilityKind'
  | 'compatibilityReason'
  | 'version';

/** The optional values are version lines: the relay's build, which an older relay leaves out, and the
 *  two versions only a version mismatch carries. */
type KindOf<V> = undefined extends V
  ? 'version'
  : [V] extends [number]
    ? 'count' | 'seat'
    : [V] extends [VacantSeatMode]
      ? 'seatMode'
      : [V] extends [CompatibilityIssue['kind']]
        ? 'compatibilityKind'
        : [V] extends [CompatibilityIssue['reason']]
          ? 'compatibilityReason'
          : 'nick' | 'detail' | 'mapId';

type ParamsOf<R> = { readonly [K in Exclude<keyof R, 'code'>]-?: KindOf<R[K]> };

/** Every code's values and how each is read; the type holds the names and kinds to the union. */
const REASON_PARAMS: { readonly [C in RelayReasonCode]: ParamsOf<Extract<RelayReason, { code: C }>> } = {
  helloFirst: {},
  helloOverdue: {},
  protocolUnsupported: { client: 'count', relay: 'count', build: 'version' },
  replaced: {},
  messageTooLarge: {},
  malformed: { detail: 'detail' },
  trafficLimit: {},
  relayFault: {},
  serverRestart: {},
  alreadyIntroduced: {},
  alreadyInRoom: {},
  notInRoom: {},
  noRoom: {},
  relayFull: { rooms: 'count' },
  gameStarted: {},
  gameNotStarted: {},
  creatorOnly: {},
  noCreator: {},
  savedRulesFixed: {},
  savedSeatsFixed: {},
  noSeat: { player: 'seat' },
  seatNotClaimable: { player: 'seat' },
  seatTaken: { player: 'seat', nick: 'nick' },
  seatModeUnavailable: { player: 'seat', mode: 'seatMode' },
  seatTribeUnavailable: { player: 'seat' },
  colorTaken: { player: 'seat', wearer: 'seat' },
  seatDifficultyUnavailable: { player: 'seat' },
  seatRequired: {},
  notMember: { nick: 'nick' },
  wrongPassword: {},
  banned: {},
  banSelf: {},
  memberNotReady: { nick: 'nick' },
  incompatible: {
    nick: 'nick',
    kind: 'compatibilityKind',
    reason: 'compatibilityReason',
    version: 'version',
    expected: 'version',
  },
  initialSaveMissing: {},
  mapDeliveryOff: {},
  mapUploadHasTick: {},
  notFromSave: {},
  initialSaveForEveryone: {},
  initialSaveTickMismatch: {},
  initialSaveFingerprintMismatch: {},
  retryTooSoon: {},
  mapProviderAway: {},
  creatorHasMap: {},
  mapNotKept: {},
  lobbyFilesFixed: {},
  noRecipient: { nick: 'nick' },
  alreadyLoaded: {},
  worldOutOfSync: {},
  notLoaded: {},
  ackOutOfOrder: { expected: 'count' },
  tickNotEmitted: { tick: 'count' },
  noWorldYet: {},
  loadingTimedOut: { nick: 'nick' },
  leftBeforeStart: { nick: 'nick' },
  commandBudget: {},
  envelopeTooLarge: {},
  seatEmpty: { player: 'seat' },
  voteSelf: {},
  notWaitedFor: { nick: 'nick' },
  voteNotOpen: { seconds: 'count' },
  noVoteToWithdraw: { nick: 'nick' },
  snapshotUnsynced: {},
  noSnapshot: {},
  initialSaveGeneration: { generation: 'count' },
  worldTickMismatch: { tick: 'count' },
  worldBeforeStart: { tick: 'count' },
  resultTickUnacknowledged: {},
  resultAlreadyReported: {},
  resultDisagreement: {},
  historyBytes: {},
  historyAge: {},
  saveUnsynced: {},
  saveOtherWorld: {},
  saveBeforeStart: {},
  saveUnacknowledged: {},
  saveExpired: {},
  saveTooLarge: {},
  accountsUnreachable: {},
  rankedUnavailable: {},
  rankedClosed: {},
  rankedUnreachable: {},
  rankedFull: {},
  ticketRequired: {},
  ticketInvalid: {},
  ticketExpired: {},
  ticketUsed: {},
  accountInRoom: {},
  notRanked: {},
  rankedFixed: {},
  rankedPhase: {},
  nationUnavailable: { nation: 'count' },
  mapNotInPool: { mapId: 'mapId' },
  speedUnavailable: {},
  opponentRequired: {},
  tooManyVetoes: { most: 'count' },
  vetoSent: {},
  mapLeftPool: { mapId: 'mapId' },
  setupTimedOut: { nick: 'nick' },
  setupRefused: { nick: 'nick' },
  setupDiffers: {},
  pausesSpent: {},
  gamePaused: {},
  winNotOffered: {},
  winnerMissing: {},
  matchDecided: {},
  matchRoomClosed: {},
};

const REASON_CODES = Object.keys(REASON_PARAMS) as readonly RelayReasonCode[];

/** Long enough for a relay's build and a client's version alike. */
const MAX_VERSION_LINE_LENGTH = Math.max(MAX_RELAY_BUILD_LENGTH, MAX_CLIENT_VERSION_LENGTH);

const CLOSING_CODES = keysOf<ClosingCode>({
  helloFirst: true,
  helloOverdue: true,
  protocolUnsupported: true,
  replaced: true,
  messageTooLarge: true,
  malformed: true,
  trafficLimit: true,
  serverRestart: true,
  accountsUnreachable: true,
  ticketRequired: true,
  ticketInvalid: true,
  ticketExpired: true,
  ticketUsed: true,
});

const COMPATIBILITY_KINDS = keysOf<CompatibilityIssue['kind']>({
  report: true,
  version: true,
  content: true,
  map: true,
  client: true,
  protocol: true,
  save: true,
});
const COMPATIBILITY_REASONS = keysOf<CompatibilityIssue['reason']>({ missing: true, mismatch: true });

export function parseRelayReason(value: unknown, at: string): RelayReason {
  const raw = asRecord(value, at);
  const code = asOneOf(raw.code, REASON_CODES, `${at}.code`);
  const reason: Record<string, string | number> = { code };
  for (const [name, kind] of Object.entries<ParamKind>(REASON_PARAMS[code])) {
    const value = parseParam(raw[name], kind, `${at}.${name}`);
    if (value !== undefined) reason[name] = value;
  }
  // Each value was read as the table names it, and the table is checked against the union.
  return reason as unknown as RelayReason;
}

/** The code a close frame names, when it is one the relay closes with. */
export function closingCode(text: string): ClosingCode | null {
  return CLOSING_CODES.find((code) => code === text) ?? null;
}

function parseParam(value: unknown, kind: ParamKind, at: string): string | number | undefined {
  switch (kind) {
    case 'count':
      return asCount(value, at);
    case 'seat':
      return parseSeatIndex(value, at);
    case 'nick':
      return parseNick(value, at);
    case 'detail':
      return asString(value, at, MAX_REASON_LENGTH);
    case 'mapId':
      return parseLine(value, at, MAX_WORLD_ID_LENGTH);
    case 'seatMode':
      return asOneOf(value, VACANT_SEAT_MODES, at);
    case 'compatibilityKind':
      return asOneOf(value, COMPATIBILITY_KINDS, at);
    case 'compatibilityReason':
      return asOneOf(value, COMPATIBILITY_REASONS, at);
    case 'version':
      return value === undefined ? undefined : parseLine(value, at, MAX_VERSION_LINE_LENGTH);
    default:
      return assertNever(kind);
  }
}
