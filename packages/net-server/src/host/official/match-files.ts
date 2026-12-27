import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  OFFICIAL_MATCH_KEPT_MS,
  type OfficialMatchResult,
  type OfficialMatchStart,
  parseMatchResult,
  parseMatchStart,
} from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay/relay-log.js';

const PAPERS_VERSION = 1;
const PAPERS_END = '.json';
const RECORDING_END = '.jsonl.gz';
const TEMPORARY_END = '.tmp';
const REJECTED_END = '.rejected';
const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIR = 0o700;

/** What the accounts server is told of a match, one request each. */
export type Delivery = 'start' | 'result' | 'recording';
const DELIVERIES: readonly Delivery[] = ['start', 'result', 'recording'];

/** All that is kept of a match beside its recording; the time of sending is written as it is sent. */
export interface MatchPapers {
  readonly start: Omit<OfficialMatchStart, 'sentAt'>;
  /** Null while the match goes on. */
  readonly result: Omit<OfficialMatchResult, 'sentAt'> | null;
  /** What the server has taken. */
  readonly taken: readonly Delivery[];
}

export interface KeptMatch {
  readonly id: string;
  readonly papers: MatchPapers;
  /** When the relay last wrote anything of the match, in Unix epoch ms. */
  readonly touchedAt: number;
  /** The size of its recording; null without one. */
  readonly recordingBytes: number | null;
}

/** The directory of the matches: a file of papers and a recording for each, both named by the match. */
export class MatchFiles {
  constructor(
    private readonly dir: string,
    private readonly log: RelayLog,
  ) {
    mkdirSync(dir, { recursive: true, mode: OWNER_ONLY_DIR });
  }

  recordingOf(id: string): string {
    return join(this.dir, `${id}${RECORDING_END}`);
  }

  /**
   * What an earlier run left, the oldest first. A recording without papers is of a match that had only just begun, and
   * goes; papers that do not read are set aside with theirs, for the operator to look into. They hold names and
   * chat, and go when any other match would. `now` is Unix epoch ms.
   */
  load(now: number): readonly KeptMatch[] {
    const names = readdirSync(this.dir);
    const kept = names.flatMap((name) => {
      if (!name.endsWith(PAPERS_END)) return [];
      const match = this.read(name.slice(0, -PAPERS_END.length));
      return match === null ? [] : [match];
    });
    const known = new Set(kept.map(({ id }) => id));
    for (const name of names) {
      const recording = name.endsWith(RECORDING_END) ? name.slice(0, -RECORDING_END.length) : null;
      const path = join(this.dir, name);
      const lapsed = name.endsWith(REJECTED_END) && now - statSync(path).mtimeMs >= OFFICIAL_MATCH_KEPT_MS;
      if (lapsed || name.endsWith(TEMPORARY_END) || (recording !== null && !known.has(recording)))
        rmSync(path, { force: true });
    }
    return kept.sort((a, b) => a.papers.start.at - b.papers.start.at);
  }

  /** Written whole beside its place first, and on the disk before it takes it. */
  async write(id: string, papers: MatchPapers): Promise<void> {
    const path = this.papersOf(id);
    const temporary = `${path}${TEMPORARY_END}`;
    await writeFile(temporary, JSON.stringify({ version: PAPERS_VERSION, ...papers }), {
      mode: OWNER_ONLY_FILE,
      flush: true,
    });
    await rename(temporary, path);
  }

  async remove(id: string): Promise<void> {
    await rm(this.papersOf(id), { force: true });
    await rm(this.recordingOf(id), { force: true });
  }

  private papersOf(id: string): string {
    return join(this.dir, `${id}${PAPERS_END}`);
  }

  private read(id: string): KeptMatch | null {
    const path = this.papersOf(id);
    try {
      const papers = parsePapers(JSON.parse(readFileSync(path, 'utf8')));
      const recording = statSync(this.recordingOf(id), { throwIfNoEntry: false });
      const touched = [statSync(path), ...(recording === undefined ? [] : [recording])];
      return {
        id,
        papers,
        touchedAt: Math.round(Math.max(...touched.map(({ mtimeMs }) => mtimeMs))),
        recordingBytes: recording?.size ?? null,
      };
    } catch (err) {
      this.log('ranked match unreadable', { match: id, ...faultFields(err) });
      this.setAside(path);
      this.setAside(this.recordingOf(id));
      return null;
    }
  }

  private setAside(path: string): void {
    try {
      renameSync(path, `${path}${REJECTED_END}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
        this.log('ranked match unreadable', { path, ...faultFields(err) });
    }
  }
}

function parsePapers(value: unknown): MatchPapers {
  const raw = value as Partial<Record<keyof MatchPapers | 'version', unknown>> | null;
  if (raw?.version !== PAPERS_VERSION) throw new Error(`papers of version ${String(raw?.version)}`);
  const { sentAt: _started, ...start } = parseMatchStart({ ...(raw.start as object), sentAt: 0 });
  const { taken } = raw;
  if (!Array.isArray(taken)) throw new Error('papers without what the server has taken');
  return {
    start,
    result: raw.result === null ? null : parseKeptResult(raw.result),
    taken: DELIVERIES.filter((delivery) => taken.includes(delivery)),
  };
}

function parseKeptResult(value: unknown): MatchPapers['result'] {
  const { sentAt: _ended, ...result } = parseMatchResult({ ...(value as object), sentAt: 0 });
  return result;
}
