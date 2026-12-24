import { Transform, type TransformCallback } from 'node:stream';
import {
  type ChatLine,
  MAX_RECORDING_BYTES,
  type RecordedEntry,
  type RecordingFooter,
  type RecordingHeader,
} from '@open-northland/net-protocol';
import type { Match } from '../matches.js';

/** How a frame begins, as the relay writes it. Frames are nearly all of a recording and name no player but
 *  by seat, so they pass as bytes that nobody parses. */
const FRAME_START = Buffer.from('{"kind":"frame",');
const LINE_END = 0x0a;
const LINE_END_TEXT = '\n';
/** Any other line is far shorter; a longer one is no recording's. */
const MAX_LINE_BYTES = 1024 * 1024;
const NOTHING = Buffer.alloc(0);

type RecordedLine = RecordingHeader | RecordedEntry | RecordingFooter;

/** Who a nick of the recording is to the public. */
interface Shown {
  readonly nick: string;
  readonly deleted: boolean;
}

/**
 * Turns a match's recording, line by line, into what everybody may see: players under their names of today, no
 * chat when the operator hid it, nothing a deleted account said or was called, and no word of the relay's
 * own verdict, which may not have stood. It holds one line at a time however long the match was.
 */
export class PublicLines extends Transform {
  private held: Buffer = NOTHING;
  /** Inside a frame's line, whose rest passes as it is. */
  private passing = false;
  private bytes = 0;
  private players: ReadonlyMap<string, Shown> | null = null;

  constructor(private readonly match: Match) {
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
      done(error instanceof Error ? error : new Error(String(error)));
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
      const line = this.shown(JSON.parse(data.toString('utf8', from, end)) as RecordedLine);
      if (line !== null) this.push(`${JSON.stringify(line)}${LINE_END_TEXT}`);
      from = end + 1;
      unsent = from;
    }
    if (from > unsent) this.push(data.subarray(unsent, from));
    this.held = data.subarray(from);
  }

  private shown(line: RecordedLine): RecordedLine | null {
    if (line.kind === 'header') {
      if (line.match !== this.match.id) throw new Error('the recording is of another match');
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
        return { ...line, outcome: null };
      case 'frame':
        return line;
      default:
        // A line this build does not know may name a player.
        throw new Error('the recording holds a line of an unknown kind');
    }
  }

  private header(header: RecordingHeader): RecordingHeader {
    const names = new Map(this.match.players.map(({ account, name }) => [account, name]));
    const players = new Map(
      header.players.map(({ nick, account }, index): [string, Shown] => {
        const name = (account === null ? null : names.get(account)) ?? null;
        // No account can be called so, and the two stay apart.
        return [nick, { nick: name ?? `?${index + 1}`, deleted: name === null }];
      }),
    );
    this.players = players;
    return {
      ...header,
      players: header.players.map(({ seat, nick, flag, account }) => {
        const { nick: name, deleted } = players.get(nick) ?? { nick, deleted: true };
        return { seat, nick: name, ...(flag === undefined || deleted ? {} : { flag }), account };
      }),
    };
  }

  /** Whose name the line goes out under; null when it does not. */
  private speaker({ from }: ChatLine): string | null {
    const speaker = this.players?.get(from);
    return this.match.chatHidden || speaker === undefined || speaker.deleted ? null : speaker.nick;
  }
}
