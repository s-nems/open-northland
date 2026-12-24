import { Transform, type TransformCallback } from 'node:stream';
import {
  type ChatLine,
  MAX_RECORDING_BYTES,
  type RecordedEntry,
  type RecordedPlayer,
  type RecordingFooter,
  type RecordingHeader,
} from '@open-northland/net-protocol';
import { errorMessage } from '../../log.js';
import type { Match } from '../matches.js';

/** How a frame begins, as the relay writes it. Frames are nearly all of a recording and name no player but
 *  by seat, so they pass as bytes that nobody parses. */
const FRAME_START = Buffer.from('{"kind":"frame",');
const LINE_END = 0x0a;
const LINE_END_TEXT = '\n';
/** Any other line is far shorter; a longer one is no recording's. */
const MAX_LINE_BYTES = 1024 * 1024;
const NOTHING = Buffer.alloc(0);

/** The file holds no recording that can be shown or changed. */
export class UnreadableRecordingError extends Error {}

type RecordedLine = RecordingHeader | RecordedEntry | RecordingFooter;

/** How much of the people in a recording its reader learns. */
export interface LinesView {
  /** The name a player goes by; null takes the player's name, flag and words out. */
  readonly nameOf: (player: Pick<RecordedPlayer, 'nick' | 'account'>) => string | null;
  readonly chat: boolean;
  /** Whether the relay's own verdict is told, and what it held against whom: neither may have stood. */
  readonly verdict: boolean;
}

/** What everybody may see: players under their names of today, no chat when the operator hid it, and nothing
 *  a deleted account said or was called. */
export function publicView({ players, chatHidden }: Pick<Match, 'players' | 'chatHidden'>): LinesView {
  const names = new Map<string | null, string | null>(players.map(({ account, name }) => [account, name]));
  return { nameOf: ({ account }) => names.get(account) ?? null, chat: !chatHidden, verdict: false };
}

/** The whole recording but for what the accounts `gone` said and were called. */
export function viewWithout(gone: ReadonlySet<string>): LinesView {
  return {
    nameOf: ({ nick, account }) => (account !== null && gone.has(account) ? null : nick),
    chat: true,
    verdict: true,
  };
}

/** Who a nick of the recording is to the reader. */
interface Shown {
  readonly nick: string;
  readonly unnamed: boolean;
}

function lineOf(text: string): RecordedLine {
  try {
    return JSON.parse(text) as RecordedLine;
  } catch {
    // The parser's own words quote the line, and a log is no place for what a player said.
    throw new Error('a line of the recording is damaged');
  }
}

/** Turns a match's recording, line by line, into what `view` shows of it. It holds one line at a time
 *  however long the match was. */
export class RecordingLines extends Transform {
  private held: Buffer = NOTHING;
  /** Inside a frame's line, whose rest passes as it is. */
  private passing = false;
  private bytes = 0;
  private players: ReadonlyMap<string, Shown> | null = null;

  constructor(
    private readonly match: string,
    private readonly view: LinesView,
  ) {
    super();
  }

  override _transform(chunk: Buffer, _: BufferEncoding, done: TransformCallback): void {
    try {
      this.bytes += chunk.length;
      if (this.bytes > MAX_RECORDING_BYTES) throw new Error('the recording outgrows its limit');
      this.passLines(this.held.length === 0 ? chunk : Buffer.concat([this.held, chunk]));
      if (this.held.length > MAX_LINE_BYTES) throw new Error('a line of the recording outgrows its limit');
      done();
    } catch (error) {
      done(new UnreadableRecordingError(errorMessage(error)));
    }
  }

  // A recording cut short with its relay ends inside a line. A reader leaves that line out of a frame, and
  // the rest of any other, still held here, is not passed on.

  private passLines(data: Buffer): void {
    /** Where the frames not handed on yet begin: they go in one piece, not line by line. */
    let unsent = 0;
    let from = 0;
    while (from < data.length) {
      const end = data.indexOf(LINE_END, from);
      if (!this.passing) {
        if (end < 0 && data.length - from < FRAME_START.length) break;
        this.passing = data.subarray(from, from + FRAME_START.length).equals(FRAME_START);
        if (this.passing && this.players === null) throw new Error('the recording starts without a header');
      }
      if (this.passing) {
        this.passing = end < 0;
        from = end < 0 ? data.length : end + 1;
        continue;
      }
      if (end < 0) break;
      if (from > unsent) this.push(data.subarray(unsent, from));
      const line = this.shown(lineOf(data.toString('utf8', from, end)));
      if (line !== null) this.push(`${JSON.stringify(line)}${LINE_END_TEXT}`);
      from = end + 1;
      unsent = from;
    }
    if (from > unsent) this.push(data.subarray(unsent, from));
    this.held = data.subarray(from);
  }

  private shown(line: RecordedLine): RecordedLine | null {
    if (line.kind === 'header') {
      if (line.match !== this.match) throw new Error('the recording is of another match');
      return this.header(line);
    }
    if (this.players === null) throw new Error('the recording starts without a header');
    switch (line.kind) {
      case 'chat': {
        const speaker = this.speaker(line);
        return speaker === null ? null : { ...line, from: speaker };
      }
      case 'pause':
        return { ...line, by: line.by === null ? null : (this.players.get(line.by)?.nick ?? null) };
      case 'wait':
        return {
          ...line,
          for: line.for.flatMap(({ nick, reason }) => {
            const player = this.players?.get(nick);
            return player === undefined ? [] : [{ nick: player.nick, reason }];
          }),
        };
      case 'footer':
        return this.view.verdict ? line : { ...line, outcome: null };
      case 'divergence':
      case 'copy':
      case 'report':
      case 'fault':
        return this.view.verdict ? line : null;
      case 'frame':
        return line;
      default:
        // A line this build does not know may name a player.
        throw new Error('the recording holds a line of an unknown kind');
    }
  }

  private header(header: RecordingHeader): RecordingHeader {
    const players = new Map(
      header.players.map((player, index): [string, Shown] => {
        const name = this.view.nameOf(player);
        // No account can be called so, and the two stay apart.
        return [player.nick, { nick: name ?? `?${index + 1}`, unnamed: name === null }];
      }),
    );
    this.players = players;
    return {
      ...header,
      players: header.players.map(({ seat, nick, flag, account }) => {
        const { nick: name, unnamed } = players.get(nick) ?? { nick, unnamed: true };
        return { seat, nick: name, ...(flag === undefined || unnamed ? {} : { flag }), account };
      }),
    };
  }

  /** Whose name the line goes out under; null when it does not. */
  private speaker({ from }: ChatLine): string | null {
    const speaker = this.players?.get(from);
    return !this.view.chat || speaker === undefined || speaker.unnamed ? null : speaker.nick;
  }
}
