import { MAX_CHAT_LENGTH, MAX_CLIENT_VERSION_LENGTH, MAX_SEATS } from '../limits.js';
import type { ChatLine, WaitReason, WireCommand, WireEnvelope } from '../messages.js';
import { fingerprint } from '../parse/compatibility.js';
import { parseDuelEnd } from '../parse/ranked.js';
import { parseSeatIndex } from '../parse/seats.js';
import { asTimestamp, parseFlag, parseLine, parseNick } from '../parse/text.js';
import { parseDigest, parseStateHash, parseWireCommands } from '../parse/wire.js';
import { asArray, asBoolean, asCount, asOneOf, asRecord, asString, keysOf } from '../untrusted.js';
import {
  MAX_RECORDED_ID_LENGTH,
  MAX_RECORDED_OUTCOME_LENGTH,
  MAX_RECORDING_BYTES,
  MAX_RECORDING_TICK,
  RECORDING_FORMAT,
  RECORDING_VERSION,
  type RecordedCopy,
  type RecordedEntry,
  type RecordedFaultKind,
  type RecordedFrame,
  type RecordedPlayer,
  type RecordedSession,
  type Recording,
  type RecordingFooter,
  type RecordingHeader,
  type RecordingIdentity,
  type RefusedCommand,
  type SeatDigest,
  type SeatedPlayer,
} from './format.js';
import { unpackCommands } from './pack.js';

const LINE_END = '\n';
const ID_SHAPE = /^[A-Za-z0-9_-]+$/;
/** How a recording begins, as `JSON.stringify` writes its header. */
const HEADER_START = `{"kind":"header","format":"${RECORDING_FORMAT}"`;

const ENTRY_KINDS = keysOf<RecordedEntry['kind'] | 'footer'>({
  frame: true,
  chat: true,
  pause: true,
  wait: true,
  divergence: true,
  copy: true,
  report: true,
  fault: true,
  footer: true,
});

const COPY_STATES = keysOf<RecordedCopy['state']>({ sent: true, run: true });

const FAULTS = keysOf<RecordedFaultKind>({
  reportRefuted: true,
  reportWithheld: true,
  worldWithheld: true,
  worldUnused: true,
});

const WAIT_REASONS = keysOf<WaitReason>({
  gone: true,
  silent: true,
  loading: true,
  resync: true,
  slow: true,
});

/** Whether `text` is a recording rather than another file of the game, of whatever version. */
export function isRecording(text: string): boolean {
  return text.startsWith(HEADER_START);
}

/** What a recording was played on, read without the rest of it, which another build may write otherwise. */
export function recordingIdentity(text: string): RecordingIdentity {
  const [header = ''] = text.split('\n', 1);
  return parseIdentity(asRecord(JSON.parse(header), 'header').identity);
}

/**
 * Read a recording's text, which anyone may have written: every line is checked, and the first that is
 * no line of a recording refuses the file. Only a last line without its newline is forgiven and left
 * out, for the relay that stopped while writing it. The session descriptor belongs to the lockstep
 * package, so its parser is passed in, as is `accepts`, which knows the game's commands. One it
 * refuses is let go with its line: a player can fill megabytes with them, and what `JSON.parse` makes of
 * them takes many times their size.
 */
export function parseRecording(
  text: string,
  parseSession: (session: unknown) => RecordedSession,
  accepts: (envelope: WireEnvelope) => boolean = () => true,
): Recording {
  if (text.length > MAX_RECORDING_BYTES)
    throw new Error(`a recording holds at most ${MAX_RECORDING_BYTES} bytes`);
  let header: RecordingHeader | null = null;
  let footer: RecordingFooter | null = null;
  const entries: RecordedEntry[] = [];
  const refused: RefusedCommand[] = [];
  const order = new EntryOrder();
  let line = 0;
  for (let from = 0, end = text.indexOf(LINE_END); end >= 0; end = text.indexOf(LINE_END, from)) {
    line++;
    try {
      const raw = asRecord(JSON.parse(text.slice(from, end)), 'line');
      if (header === null) header = parseHeader(raw, parseSession);
      else if (footer !== null) throw new Error('nothing may follow the footer');
      else {
        const read = parseEntry(raw);
        if (read.kind === 'footer') footer = read;
        else {
          order.take(read);
          entries.push(
            read.kind === 'frame' ? readAgain(text.slice(from, end), read, accepts, refused) : read,
          );
        }
      }
    } catch (err) {
      throw new Error(`recording line ${line}: ${err instanceof Error ? err.message : String(err)}`);
    }
    from = end + LINE_END.length;
  }
  if (header === null) throw new Error('the recording has no whole header');
  return { header, entries, refused, footer };
}

/** The frame on `line` with what the game takes alone; what it does not goes to `refused`, by seat and tick. */
function readAgain(
  line: string,
  { kind, tick, commands }: RecordedFrame,
  accepts: (envelope: WireEnvelope) => boolean,
  refused: RefusedCommand[],
): RecordedFrame {
  for (const { envelope } of commands)
    if (!accepts(envelope))
      refused.push({ tick, seat: envelope.origin === 'player' ? envelope.player : null });
  return {
    kind,
    tick,
    get commands() {
      const raw = asRecord(JSON.parse(line), 'line');
      return parseFrameCommands(raw.commands).filter(({ envelope }) => accepts(envelope));
    },
  };
}

function parseFrameCommands(value: unknown): readonly WireCommand[] {
  return parseWireCommands(unpackCommands(value, 'frame.commands'), 'frame.commands');
}

/** Holds the entries to the order a clock gives them: ticks never go back, and no tick has two frames. */
class EntryOrder {
  private lastTick: number | null = null;
  private lastFrame = 0;

  take(entry: RecordedEntry): void {
    const { tick } = entry;
    if (this.lastTick !== null && (tick === null || tick < this.lastTick))
      throw new Error(`${entry.kind}.tick: ${tick} is before the tick ${this.lastTick} above it`);
    if (entry.kind === 'frame') {
      if (entry.tick <= this.lastFrame) throw new Error(`frame.tick: a second frame for ${entry.tick}`);
      this.lastFrame = entry.tick;
    }
    this.lastTick = tick;
  }
}

function parseHeader(
  raw: Record<string, unknown>,
  parseSession: (session: unknown) => RecordedSession,
): RecordingHeader {
  if (raw.kind !== 'header' || raw.format !== RECORDING_FORMAT)
    throw new Error('expected the header of a recording');
  if (raw.version !== RECORDING_VERSION) throw new Error('unsupported recording version');
  const session = parseSession(raw.session);
  const players = parseRecordedPlayers(raw.players, 'header.players');
  for (const { seat } of players) {
    if (!session.seats.some(({ player, mode }) => player === seat && mode === 'human'))
      throw new Error(`header.players: seat ${seat} is no person's in the session`);
  }
  return {
    kind: 'header',
    format: RECORDING_FORMAT,
    version: RECORDING_VERSION,
    match: raw.match === null ? null : parseId(raw.match, 'header.match'),
    startedAt: parseWallTime(raw.startedAt, 'header.startedAt'),
    session,
    players,
    identity: parseIdentity(raw.identity),
  };
}

function parseIdentity(value: unknown): RecordingIdentity {
  const at = 'header.identity';
  const raw = asRecord(value, at);
  return {
    client: parseLine(raw.client, `${at}.client`, MAX_CLIENT_VERSION_LENGTH),
    version: parseLine(raw.version, `${at}.version`, MAX_CLIENT_VERSION_LENGTH),
    content: fingerprint(raw.content, `${at}.content`),
    map: raw.map === null ? null : fingerprint(raw.map, `${at}.map`),
  };
}

function parseEntry(raw: Record<string, unknown>): RecordedEntry | RecordingFooter {
  const kind = asOneOf(raw.kind, ENTRY_KINDS, 'line.kind');
  switch (kind) {
    case 'frame': {
      const commands = parseFrameCommands(raw.commands);
      if (commands.length === 0) throw new Error('frame.commands: a recorded frame carries commands');
      return { kind, tick: parseTick(raw.tick, 'frame.tick'), commands };
    }
    case 'chat':
      return { kind, ...parseChatLine(raw, 'chat') };
    case 'pause':
      return {
        kind,
        paused: asBoolean(raw.paused, 'pause.paused'),
        by: raw.by === null ? null : parseNick(raw.by, 'pause.by'),
        ...parseMoment(raw, 'pause'),
      };
    case 'wait':
      return {
        kind,
        for: asArray(raw.for, 'wait.for').map((entry, i) => {
          const at = `wait.for[${i}]`;
          const member = asRecord(entry, at);
          return {
            nick: parseNick(member.nick, `${at}.nick`),
            reason: asOneOf(member.reason, WAIT_REASONS, `${at}.reason`),
          };
        }),
        ...parseMoment(raw, 'wait'),
      };
    case 'divergence':
      return {
        kind,
        reference: parseSeatDigest(raw.reference, 'divergence.reference'),
        other: parseSeatDigest(raw.other, 'divergence.other'),
        ...parseEvidence(raw, 'divergence'),
      };
    case 'copy':
      return {
        kind,
        from: parseSeatIndex(raw.from, 'copy.from'),
        to: parseSeatIndex(raw.to, 'copy.to'),
        state: asOneOf(raw.state, COPY_STATES, 'copy.state'),
        ...(raw.fingerprint === undefined
          ? {}
          : { fingerprint: fingerprint(raw.fingerprint, 'copy.fingerprint') }),
        ...parseEvidence(raw, 'copy'),
      };
    case 'report':
      return {
        kind,
        seat: parseSeatIndex(raw.seat, 'report.seat'),
        hash: parseStateHash(raw.hash, 'report.hash'),
        ...parseDuelEnd(raw, 'report'),
        ...parseEvidence(raw, 'report'),
      };
    case 'fault':
      return {
        kind,
        seat: parseSeatIndex(raw.seat, 'fault.seat'),
        what: asOneOf(raw.what, FAULTS, 'fault.what'),
        ...parseEvidence(raw, 'fault'),
      };
    case 'footer':
      return {
        kind,
        at: parseWallTime(raw.at, 'footer.at'),
        tick: parseTick(raw.tick, 'footer.tick'),
        hash: raw.hash === null ? null : parseStateHash(raw.hash, 'footer.hash'),
        outcome: raw.outcome === null ? null : parseOutcome(raw.outcome),
      };
  }
}

function parseOutcome(value: unknown): Readonly<Record<string, unknown>> {
  const outcome = asRecord(value, 'footer.outcome');
  if (JSON.stringify(outcome).length > MAX_RECORDED_OUTCOME_LENGTH)
    throw new Error(`footer.outcome: longer than ${MAX_RECORDED_OUTCOME_LENGTH} characters`);
  return outcome;
}

/** The people of a game, one to a seat. */
export function parseSeatedPlayers(value: unknown, at: string): readonly SeatedPlayer[] {
  const rows = asArray(value, at);
  if (rows.length > MAX_SEATS) throw new Error(`${at}: more than ${MAX_SEATS} players`);
  const players = rows.map((entry, i): SeatedPlayer => {
    const row = `${at}[${i}]`;
    const raw = asRecord(entry, row);
    return {
      seat: parseSeatIndex(raw.seat, `${row}.seat`),
      nick: parseNick(raw.nick, `${row}.nick`),
      ...parseFlag(raw, `${row}.flag`),
    };
  });
  if (new Set(players.map(({ seat }) => seat)).size < players.length)
    throw new Error(`${at}: two players in one seat`);
  return players;
}

/** The header's players; a nick is what tells whose account said a chat line, so no two share one. */
function parseRecordedPlayers(value: unknown, at: string): readonly RecordedPlayer[] {
  const rows = asArray(value, at);
  const players = parseSeatedPlayers(rows, at).map((player, i) => {
    const { account } = asRecord(rows[i], `${at}[${i}]`);
    return { ...player, account: account === null ? null : parseId(account, `${at}[${i}].account`) };
  });
  if (new Set(players.map(({ nick }) => nick)).size < players.length)
    throw new Error(`${at}: two players of one nick`);
  return players;
}

/** A room's chat as a file holds it, in the order it was said. */
export function parseChatLines(value: unknown, at: string): readonly ChatLine[] {
  return asArray(value, at).map((entry, i) => parseChatLine(asRecord(entry, `${at}[${i}]`), `${at}[${i}]`));
}

function parseChatLine(raw: Record<string, unknown>, at: string): ChatLine {
  return {
    from: parseNick(raw.from, `${at}.from`),
    ...parseFlag(raw, `${at}.flag`),
    text: parseLine(raw.text, `${at}.text`, MAX_CHAT_LENGTH),
    ...parseMoment(raw, at),
  };
}

function parseMoment(raw: Record<string, unknown>, at: string): Pick<ChatLine, 'at' | 'tick'> {
  return {
    at: asTimestamp(raw.at, `${at}.at`),
    tick: raw.tick === null ? null : parseTick(raw.tick, `${at}.tick`),
  };
}

function parseEvidence(
  raw: Record<string, unknown>,
  at: string,
): Pick<ChatLine, 'at' | 'tick'> & { readonly of: number } {
  return { of: parseTick(raw.of, `${at}.of`), ...parseMoment(raw, at) };
}

function parseSeatDigest(value: unknown, at: string): SeatDigest {
  const raw = asRecord(value, at);
  return { seat: parseSeatIndex(raw.seat, `${at}.seat`), digest: parseDigest(raw.digest, `${at}.digest`) };
}

function parseTick(value: unknown, at: string): number {
  const tick = asCount(value, at);
  if (tick > MAX_RECORDING_TICK) throw new Error(`${at}: ${tick} is past the last tick a game reaches`);
  return tick;
}

function parseWallTime(value: unknown, at: string): number {
  return asTimestamp(asCount(value, at), at);
}

function parseId(value: unknown, at: string): string {
  const id = asString(value, at, MAX_RECORDED_ID_LENGTH);
  if (!ID_SHAPE.test(id)) throw new Error(`${at}: expected url-safe characters`);
  return id;
}
