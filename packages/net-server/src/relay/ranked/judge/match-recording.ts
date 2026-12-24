import type {
  AccountId,
  ChatLine,
  RankedReason,
  WaitedMember,
  WireFrame,
} from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay-log.js';

/** When something happened: the relay's wall clock, and the clock's next tick, null before it runs. */
export type RecordedMoment = Pick<ChatLine, 'at' | 'tick'>;

/** What the footer of a recording says about the match. */
export interface RecordedEnd extends Pick<ChatLine, 'at'> {
  readonly tick: number;
  readonly hash: string | null;
  readonly outcome: {
    readonly winner: AccountId | null;
    readonly reason: RankedReason;
    readonly review: boolean;
    readonly exit: AccountId | null;
  };
}

/** Where a match's recording goes, line by line as it happens. */
export interface RecordingSink {
  /** Every frame the clock emits, one without commands included. */
  frame(frame: WireFrame): void;
  chat(line: ChatLine): void;
  pause(pause: RecordedMoment & { readonly paused: boolean; readonly by: string }): void;
  /** The players the clock waits for from here on; none ends the wait. */
  wait(wait: RecordedMoment & { readonly for: readonly Pick<WaitedMember, 'nick' | 'reason'>[] }): void;
  finish(end: RecordedEnd): void;
}

/** A match's recording as the game writes it: a sink that fails costs the match its recording, never the
 *  game. Nothing more is written after the first failure, since the gap makes the rest worthless. */
export class MatchRecording implements RecordingSink {
  private failed = false;

  constructor(
    private readonly sink: RecordingSink,
    private readonly log: RelayLog,
  ) {}

  /** Whether the sink took everything so far. */
  get whole(): boolean {
    return !this.failed;
  }

  frame(...line: Parameters<RecordingSink['frame']>): void {
    this.write(() => this.sink.frame(...line));
  }

  chat(...line: Parameters<RecordingSink['chat']>): void {
    this.write(() => this.sink.chat(...line));
  }

  pause(...line: Parameters<RecordingSink['pause']>): void {
    this.write(() => this.sink.pause(...line));
  }

  wait(...line: Parameters<RecordingSink['wait']>): void {
    this.write(() => this.sink.wait(...line));
  }

  finish(...line: Parameters<RecordingSink['finish']>): void {
    this.write(() => this.sink.finish(...line));
  }

  private write(line: () => void): void {
    if (this.failed) return;
    try {
      line();
    } catch (err) {
      this.failed = true;
      this.log('recording fault', faultFields(err));
    }
  }
}
