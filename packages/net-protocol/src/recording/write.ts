import type { ChatLine, WireFrame } from '../messages.js';
import {
  RECORDING_FORMAT,
  RECORDING_VERSION,
  type RecordedCopy,
  type RecordedDivergence,
  type RecordedEntry,
  type RecordedFault,
  type RecordedPause,
  type RecordedReport,
  type RecordedWait,
  type RecordingFooter,
  type RecordingHeader,
} from './format.js';

/** What a recording's header is made of; the writer adds the format's own fields. */
export type RecordingStart = Omit<RecordingHeader, 'kind' | 'format' | 'version'>;

/**
 * Turns one game into the lines of its recording, handing each to `write` with its newline. The relay
 * calls it in the order things happen, from the start of the game on; what it says after `finish` is no
 * part of the game and writes nothing.
 */
export class RecordingWriter {
  private finished = false;

  constructor(
    private readonly write: (line: string) => void,
    start: RecordingStart,
  ) {
    // The descriptor at hand may be one member's, whose own seat a recording of the room leaves out.
    const { localSeat: _localSeat, ...session } = start.session as RecordingStart['session'] & {
      readonly localSeat?: unknown;
    };
    this.line({
      kind: 'header',
      format: RECORDING_FORMAT,
      version: RECORDING_VERSION,
      ...start,
      session,
    });
  }

  /** Take every frame the clock emits; one without commands needs no line. */
  frame({ tick, commands }: WireFrame): void {
    if (commands.length > 0) this.line({ kind: 'frame', tick, commands });
  }

  chat({ from, flag, text, at, tick }: ChatLine): void {
    this.line({ kind: 'chat', from, ...(flag === undefined ? {} : { flag }), text, at, tick });
  }

  pause(pause: Omit<RecordedPause, 'kind'>): void {
    this.line({ kind: 'pause', ...pause });
  }

  wait(wait: Omit<RecordedWait, 'kind'>): void {
    this.line({ kind: 'wait', ...wait });
  }

  /** What the relay saw of a disagreement between the players' worlds. */
  evidence(seen: RecordedDivergence | RecordedCopy | RecordedReport | RecordedFault): void {
    this.line(seen);
  }

  finish(footer: Omit<RecordingFooter, 'kind'>): void {
    this.line({ kind: 'footer', ...footer });
    this.finished = true;
  }

  private line(entry: RecordingHeader | RecordedEntry | RecordingFooter): void {
    if (!this.finished) this.write(`${JSON.stringify(entry)}\n`);
  }
}
