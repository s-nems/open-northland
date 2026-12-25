import type { Log } from '../../log.js';
import { confirms, counts } from '../matches.js';
import { leaderOf, type Notices } from '../notices/notices.js';
import type { QuietWorker } from '../quiet-work.js';
import type { Ranked } from '../ranked.js';
import type { RecordingStore } from '../recordings/recording-store.js';
import { conclusionOf } from './conclusion.js';
import type { PlayedAgain, RerunReport } from './report.js';
import type { RerunResult } from './rerun-table.js';
import type { RerunRunner } from './runner.js';

/** The content's host may be down for as long as a release takes. */
const RETRY_MS = 15 * 60_000;
const MS_PER_SECOND = 1000;

export interface RerunsOptions {
  readonly ranked: Ranked;
  readonly recordings: Pick<RecordingStore, 'pathOf'>;
  readonly runner: RerunRunner;
  /** The game's web host, without a trailing slash. */
  readonly contentUrl: string;
  /** Absolute path of the directory that keeps the content read from it. */
  readonly cacheDir: string;
  readonly notices: Pick<Notices, 'ended'> | null;
  readonly log: Log;
}

/**
 * Runs matches again from their recordings: at once one that is in review or that an operator asked for, at
 * night every settled one, as a check on changed games. One in review ends as its re-run did. One whose
 * points stand goes into review when its re-run ended otherwise, and only the operator moves its points.
 */
export class Reruns implements QuietWorker {
  constructor(private readonly options: RerunsOptions) {
    const { ranked, log } = options;
    for (const id of ranked.reruns.brokenOff()) {
      // It may be what took the server down, so it is not tried again unasked.
      ranked.reruns.end(id, 'unfinished', 'the server went down while it ran');
      log('match re-run broken off', { match: id });
    }
  }

  next(night: boolean): (() => Promise<void>) | null {
    const { reruns } = this.options.ranked;
    const id = reruns.nextWaiting() ?? (night ? reruns.nextUnchecked() : null);
    return id === null ? null : () => this.rerun(id);
  }

  /** Ends the run going on; it starts anew with the server. */
  stop(): void {
    this.options.runner.stop();
  }

  private async rerun(id: string): Promise<void> {
    const { ranked, recordings, runner, contentUrl, cacheDir, notices, log } = this.options;
    const { matches, reruns } = ranked;
    const match = matches.byId(id);
    const recording = match === null ? null : recordings.pathOf(match);
    if (match === null || recording === null) {
      reruns.end(id, 'refused', 'the match has no recording');
      return;
    }
    reruns.begin(id);
    const { map, speed, players } = match;
    const began = performance.now();
    const report = await runner.run({ match: id, map, speed, players, recording, contentUrl, cacheDir });
    const seconds = Math.round((performance.now() - began) / MS_PER_SECOND);
    if (report.kind === 'stopped') {
      reruns.release(id);
      return;
    }
    const leader = leaderOf(ranked, match.season);
    // The operator may have decided the match meanwhile, so it is read anew.
    const { result, note } = ranked.database.transaction(() => this.conclude(id, report));
    const { tick = null, memoryMb = null } = report.kind === 'played' ? report : {};
    log('match re-run', { match: id, result, note, tick, seconds, memoryMb });
    const now = matches.byId(id);
    if (result === 'decided' && now !== null) notices?.ended(now, leader);
  }

  /** Writes what came of the run, on the match and beside it. */
  private conclude(
    id: string,
    report: Exclude<RerunReport, { kind: 'stopped' }>,
  ): { readonly result: RerunResult; readonly note: string } {
    const { reruns, now } = this.options.ranked;
    const { result, note } =
      report.kind === 'played' ? this.weigh(id, report) : { result: report.kind, note: report.note };
    reruns.end(id, result, note, result === 'later' ? now() + RETRY_MS : null);
    return { result, note };
  }

  private weigh(id: string, run: PlayedAgain): { readonly result: RerunResult; readonly note: string } {
    const { matches } = this.options.ranked;
    const match = matches.byId(id);
    if (match === null) throw new Error(`the match ${id} is gone`);
    const { verdict, note } = conclusionOf(match, run);
    if (counts(match)) {
      if (verdict !== null && confirms(verdict, match)) {
        matches.decide(id, verdict, 'rerun');
        return { result: 'agreed', note };
      }
      matches.dispute(id);
      return { result: match.ending === 'operator' ? 'noted' : 'disputed', note };
    }
    if (match.state !== 'review') return { result: 'noted', note };
    if (verdict === null) return { result: 'undecided', note };
    matches.decide(id, verdict, 'rerun');
    return { result: 'decided', note };
  }
}
