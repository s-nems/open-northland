import { rm } from 'node:fs/promises';
import {
  MAX_LIVE_MATCHES,
  OFFICIAL_MATCH_KEPT_MS,
  OFFICIAL_ROUTES,
  type OfficialOutcome,
  type OfficialResultAnswer,
  parseResultAnswer,
} from '@open-northland/net-protocol';
import type { RankedMatch, RankedOutcome, RankedSettlement } from '../../relay/ranked/host.js';
import { faultFields, type RelayLog } from '../../relay/relay-log.js';
import type { ApiAnswer, RankedApi, Remedy } from './api-client.js';
import type { Delivery, KeptMatch, MatchFiles, MatchPapers } from './match-files.js';
import { mendRecording, RecordingFile } from './recording-file.js';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
/** The most play a recording may lose when the relay dies. */
export const RECORDING_FLUSH_MS = 3000;
/** The pause after a delivery that failed, doubled by each further one up to the longest. */
export const RETRY_FIRST_MS = 2000;
export const RETRY_LONGEST_MS = 5 * MS_PER_MINUTE;
/** A result waits for its recording this many failures long. Then it goes ahead: two players should not hang on
 *  a file somebody's proxy finds too large. One to be run again waits for the recording at the server, which
 *  takes it at any time, and holds up no other match of theirs there. */
const RECORDING_PATIENCE = 4;
/** How long a match the server has taken stays, for an operator who wants to look at it. */
export const DELIVERED_KEPT_MS = MS_PER_DAY;
const HOUSEKEEPING_MS = MS_PER_MINUTE;
/** The most the matches may take on the disk, but for what running recordings add between two flushes. A
 *  recording is a few hundred KiB as a rule. */
const MAX_QUEUE_BYTES = 1024 * 1024 * 1024;

const UNRATED: RankedSettlement = { state: 'unrated', changes: [] };
const CHECKED: RankedSettlement = { state: 'review', changes: [] };
/** How a match ends whose relay died. The recording that is left tells no tick the players agreed on. */
const CUT_SHORT: OfficialOutcome = {
  winner: null,
  reason: 'server',
  tick: 0,
  review: false,
  recorded: false,
};

interface Entry {
  readonly id: string;
  papers: MatchPapers;
  /** The recording while lines still come. */
  writing: RecordingFile | null;
  /** The size of the closed recording; null without one. */
  recordingBytes: number | null;
  /** What the disk still owes the match, one thing after another. */
  settling: Promise<void>;
  /** When it ended or the server took it, in Unix epoch ms. */
  touchedAt: number;
  /** Failed deliveries since the last one the server took, or since it was last known to answer. */
  failures: number;
  /** On the monotonic clock. */
  retryAt: number;
  /** The players know that their points follow. */
  toldPending: boolean;
  /** The server will never take the match; the next start of the relay asks once more. */
  refused: boolean;
}

/** Recordings go one after another beside everything else: a slow upload must hold up no start and no result. */
type Lane = 'uploads' | 'words';
const LANES: readonly Lane[] = ['words', 'uploads'];
const laneOf = (delivery: Delivery): Lane => (delivery === 'recording' ? 'uploads' : 'words');

export interface MatchQueueOptions {
  readonly api: Pick<RankedApi, 'ask' | 'upload'>;
  readonly files: MatchFiles;
  /** Told what became of a match, first `pending` when the server takes long, or `review` at once where the
   *  relay's word on the winner is to be checked. */
  readonly settled: (matchId: string, settlement: RankedSettlement) => void;
  readonly log: RelayLog;
  /** Unix epoch milliseconds. */
  readonly wallClock?: () => number;
  readonly maxBytes?: number;
}

/**
 * The ranked matches between the room that plays them and the server that rates them. Each is written down
 * as it goes and kept until the server has its start, its recording and its result, in that order, so
 * neither a server that is away nor a relay that dies loses one. A match an earlier run left without an end
 * is over: its room died with the process.
 */
export class MatchQueue {
  private readonly entries = new Map<string, Entry>();
  private readonly wallClock: () => number;
  private readonly maxBytes: number;
  /** The monotonic time of the last poll. */
  private now = 0;
  private nextFlushAt = 0;
  private nextHousekeepingAt = 0;
  private readonly delivering = new Set<Lane>();
  private closed = false;

  constructor(private readonly options: MatchQueueOptions) {
    this.wallClock = options.wallClock ?? Date.now;
    this.maxBytes = options.maxBytes ?? MAX_QUEUE_BYTES;
    for (const match of options.files.load(this.wallClock())) this.takeUp(match);
  }

  /** The matches the server must not give up: played here, or about to be delivered. */
  live(): readonly string[] {
    return [...this.entries.values()]
      .filter((entry) => !entry.refused && !this.delivered(entry))
      .slice(-MAX_LIVE_MATCHES)
      .map(({ id }) => id);
  }

  /** The match is known from here on: the next word to the server names it as one that goes on. */
  started({ matchId, mapId, session: { speed }, players }: RankedMatch): void {
    const [first, second] = players.map(({ account, seat, nation }) => ({ account, seat, nation }));
    if (first === undefined || second === undefined) throw new Error('a ranked match has two players');
    const room = this.makeRoom();
    const at = this.wallClock();
    const start = { map: mapId, speed, players: [first, second], at } as const;
    const entry = this.add(matchId, { start, result: null, taken: [] }, at);
    this.afterwards(entry, () => this.save(entry));
    // Without room for its recording the match is played all the same, and its result kept.
    if (!room) return;
    entry.writing = new RecordingFile(this.options.files.recordingOf(matchId), (failure) =>
      this.options.log('ranked recording lost', { match: matchId, ...faultFields(failure) }),
    );
  }

  /** Take the next line of a match's recording. Throws once it cannot be kept. */
  record(id: string, line: string): void {
    const writing = this.entries.get(id)?.writing ?? null;
    if (writing === null) throw new Error('the match has no recording');
    writing.write(line);
  }

  ended({ matchId }: RankedMatch, outcome: RankedOutcome): void {
    const entry = this.entries.get(matchId);
    if (entry === undefined) throw new Error('the match never started');
    const endedAt = this.wallClock();
    if (outcome.review && outcome.winner !== null) {
      // Told only once the server took it, the check would take back a win the player had just seen.
      entry.toldPending = true;
      this.options.settled(matchId, CHECKED);
    }
    this.afterwards(entry, async () => {
      const recorded = await this.closeRecording(entry);
      this.conclude(entry, { ...outcome, recorded: outcome.recorded && recorded }, endedAt);
      await this.save(entry);
      if (entry.refused) this.options.settled(matchId, UNRATED);
    });
  }

  /** `now` is monotonic. */
  poll(now: number): void {
    if (this.closed) return;
    this.now = now;
    if (now >= this.nextFlushAt) {
      this.nextFlushAt = now + RECORDING_FLUSH_MS;
      for (const { writing } of this.entries.values()) writing?.flush();
      this.cutWhatDoesNotFit();
    }
    if (now >= this.nextHousekeepingAt) {
      this.nextHousekeepingAt = now + HOUSEKEEPING_MS;
      this.keepHouse();
    }
    for (const lane of LANES) this.deliverNext(lane, now);
  }

  private deliverNext(lane: Lane, now: number): void {
    if (this.delivering.has(lane)) return;
    const due = this.nextDue(lane, now);
    if (due === null) return;
    this.delivering.add(lane);
    this.deliver(due.entry, due.delivery)
      .catch((err: unknown) => this.options.log('ranked queue fault', faultFields(err)))
      .finally(() => this.delivering.delete(lane));
  }

  /** The server answers again: what waited out its silence goes now. */
  retryNow(): void {
    for (const entry of this.entries.values()) {
      entry.failures = 0;
      entry.retryAt = 0;
    }
  }

  /** Bring what is known to the disk. A match still under way is left without an end, as by a crash. */
  async close(): Promise<void> {
    this.closed = true;
    const entries = [...this.entries.values()];
    await Promise.all(
      entries.map((entry) => {
        this.afterwards(entry, async () => {
          await this.closeRecording(entry);
        });
        return entry.settling;
      }),
    );
  }

  private add(id: string, papers: MatchPapers, touchedAt: number): Entry {
    const entry: Entry = {
      id,
      papers,
      writing: null,
      recordingBytes: null,
      settling: Promise.resolve(),
      touchedAt,
      failures: 0,
      retryAt: 0,
      toldPending: false,
      refused: false,
    };
    this.entries.set(id, entry);
    return entry;
  }

  /** A match of an earlier run. Its recording is whole up to the last flush, and made a proper file. */
  private takeUp({ id, papers, touchedAt, recordingBytes }: KeptMatch): void {
    const entry = this.add(id, papers, touchedAt);
    entry.recordingBytes = recordingBytes;
    if (papers.result !== null) return;
    this.options.log('ranked match cut short', { match: id });
    this.afterwards(entry, async () => {
      if (recordingBytes !== null) await this.mend(entry);
      this.conclude(entry, CUT_SHORT, touchedAt);
      await this.save(entry);
    });
  }

  private async mend(entry: Entry): Promise<void> {
    const { files, log } = this.options;
    try {
      await mendRecording(files.recordingOf(entry.id));
    } catch (err) {
      log('ranked recording lost', { match: entry.id, ...faultFields(err) });
      entry.recordingBytes = null;
      await rm(files.recordingOf(entry.id), { force: true });
    }
  }

  /** The match is over, and due. */
  private conclude(entry: Entry, outcome: OfficialOutcome, endedAt: number): void {
    entry.papers = { ...entry.papers, result: { outcome, endedAt } };
    entry.touchedAt = endedAt;
    entry.retryAt = 0;
  }

  /** Whether the whole recording reached its file. */
  private async closeRecording(entry: Entry): Promise<boolean> {
    const { writing } = entry;
    if (writing === null) return false;
    const kept = await writing.finish();
    entry.writing = null;
    entry.recordingBytes = kept ? writing.size : null;
    return kept && !writing.cut;
  }

  /** The match goes on from memory when the disk does not take its papers; only a restart loses it then. */
  private async save({ id, papers }: Entry): Promise<void> {
    try {
      await this.options.files.write(id, papers);
    } catch (err) {
      this.options.log('ranked match not kept', { match: id, ...faultFields(err) });
    }
  }

  /** What the disk still owes a match happens in order, and a fault in it stays in it. */
  private afterwards(entry: Entry, work: () => Promise<void>): void {
    entry.settling = entry.settling
      .then(work)
      .catch((err: unknown) =>
        this.options.log('ranked queue fault', { match: entry.id, ...faultFields(err) }),
      );
  }

  private drop(entry: Entry): void {
    this.entries.delete(entry.id);
    this.afterwards(entry, async () => {
      await this.closeRecording(entry);
      await this.options.files.remove(entry.id);
    });
  }

  /** What the server is to be told of the match next; null while there is nothing. */
  private nextOf({ papers, recordingBytes, failures, refused }: Entry): Delivery | null {
    if (refused) return null;
    const { result, taken } = papers;
    if (!taken.includes('start')) return 'start';
    if (result === null) return null;
    const recordingWaits = recordingBytes !== null && !taken.includes('recording');
    const resultWaits = !taken.includes('result');
    if (recordingWaits && (failures < RECORDING_PATIENCE || !resultWaits)) return 'recording';
    return resultWaits ? 'result' : null;
  }

  private delivered(entry: Entry): boolean {
    return entry.papers.result !== null && this.nextOf(entry) === null && !entry.refused;
  }

  /** The oldest match that waits, those that have just begun first. */
  private nextDue(lane: Lane, now: number): { readonly entry: Entry; readonly delivery: Delivery } | null {
    let found: { readonly entry: Entry; readonly delivery: Delivery } | null = null;
    for (const entry of this.entries.values()) {
      if (now < entry.retryAt) continue;
      const delivery = this.nextOf(entry);
      if (delivery === null || laneOf(delivery) !== lane) continue;
      if (delivery === 'start') return { entry, delivery };
      found ??= { entry, delivery };
    }
    return found;
  }

  private async deliver(entry: Entry, delivery: Delivery): Promise<void> {
    // The papers of the match may still be on their way to the disk, and its recording being closed.
    await entry.settling;
    if (this.nextOf(entry) !== delivery) return;
    const answer = await this.send(entry.id, entry.papers, delivery);
    if (this.closed) return;
    if (!answer.ok) {
      this.failed(entry, delivery, answer);
      return;
    }
    // The match may have ended meanwhile, so its papers are read again.
    entry.papers = { ...entry.papers, taken: [...entry.papers.taken, delivery] };
    entry.touchedAt = this.wallClock();
    entry.failures = 0;
    this.afterwards(entry, () => this.save(entry));
    if (answer.body === null) return;
    const { state, changes } = answer.body;
    this.options.log('ranked match delivered', { match: entry.id, state });
    this.options.settled(entry.id, { state, changes });
  }

  /** Only the answer to a result says anything. */
  private send(
    id: string,
    papers: MatchPapers,
    delivery: Delivery,
  ): Promise<ApiAnswer<OfficialResultAnswer | null>> {
    const { api, files } = this.options;
    const sentAt = this.wallClock();
    switch (delivery) {
      case 'start':
        return api.ask('PUT', OFFICIAL_ROUTES.match(id), { ...papers.start, sentAt }, () => null);
      case 'recording':
        return api.upload(OFFICIAL_ROUTES.recording(id), files.recordingOf(id));
      case 'result':
        return api.ask('POST', OFFICIAL_ROUTES.result(id), { ...papers.result, sentAt }, parseResultAnswer);
    }
  }

  private failed(
    entry: Entry,
    delivery: Delivery,
    { remedy, reason }: { readonly remedy: Remedy; readonly reason: string },
  ): void {
    const { id, papers } = entry;
    entry.failures++;
    entry.retryAt = this.now + Math.min(RETRY_FIRST_MS * 2 ** (entry.failures - 1), RETRY_LONGEST_MS);
    const { log, settled } = this.options;
    const fields = { match: id, delivery, reason, failures: entry.failures };
    const waited = papers.result !== null && !papers.taken.includes('result');
    if (remedy === 'never' && delivery === 'recording') {
      // The points need none, unless the match was to be run again, and that is the server's to see.
      entry.recordingBytes = null;
      log('ranked recording refused', fields);
      return;
    }
    if (remedy === 'never') {
      entry.refused = true;
      log('ranked match refused', fields);
      if (waited) settled(id, UNRATED);
      return;
    }
    if (remedy === 'start') entry.papers = { ...papers, taken: [] };
    log('ranked delivery failed', fields);
    if (!waited || entry.toldPending) return;
    entry.toldPending = true;
    settled(id, { state: 'pending', changes: [] });
  }

  private bytes(): number {
    let bytes = 0;
    for (const { writing, recordingBytes } of this.entries.values())
      bytes += writing?.size ?? recordingBytes ?? 0;
    return bytes;
  }

  /** Whether there is room for one more recording. Delivered matches make some, the oldest of them first. */
  private makeRoom(): boolean {
    for (const entry of [...this.entries.values()]) {
      if (this.bytes() < this.maxBytes) break;
      if (this.delivered(entry)) this.drop(entry);
    }
    if (this.bytes() < this.maxBytes) return true;
    this.options.log('ranked queue full', {
      matches: this.entries.size,
      bytes: this.bytes(),
      maxBytes: this.maxBytes,
      lost: 'recordings, until the accounts server takes the matches that wait',
    });
    return false;
  }

  /** Without room left the running recordings end where they are, and their matches go on. */
  private cutWhatDoesNotFit(): void {
    const running = [...this.entries.values()].filter(({ writing }) => writing !== null && !writing.cut);
    if (running.length === 0 || this.makeRoom()) return;
    for (const { id, writing } of running) {
      writing?.cutOff();
      this.options.log('ranked recording cut', { match: id });
    }
  }

  private keepHouse(): void {
    const now = this.wallClock();
    for (const entry of [...this.entries.values()]) {
      if (entry.papers.result === null) continue;
      const age = now - entry.touchedAt;
      if (this.delivered(entry) ? age < DELIVERED_KEPT_MS : age < OFFICIAL_MATCH_KEPT_MS) continue;
      if (!this.delivered(entry)) this.options.log('ranked match given up', { match: entry.id });
      this.drop(entry);
    }
  }
}
