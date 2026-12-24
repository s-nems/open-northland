import type { RankedNotice } from '@open-northland/data';
import type { OfficialRoom } from '@open-northland/net-protocol';
import type { OutgoingFetch } from '../../http/outgoing.js';
import type { Log } from '../../log.js';
import type { Match } from '../matches.js';
import { shownRating } from '../players.js';
import type { Ranked } from '../ranked.js';
import { NEWCOMER } from '../rating.js';
import type { Season } from '../seasons.js';
import { NoticeSender } from './sender.js';
import { NOTICE_TEXTS, type NoticeLanguage, type Placed } from './texts.js';

/** A room announced at once would often be full or gone before anybody read of it. */
const WAIT_BEFORE_NOTICE_MS = 20_000;
/** Rooms opened again and again are one notice. */
const NEXT_WAITING_MS = 15 * 60_000;
const BEST_OF_SEASON = 3;

export interface NoticesConfig {
  /** The webhook of a chat that takes `{ content }`. Whoever has it can post, so it is a secret. */
  readonly url: string;
  readonly language: NoticeLanguage;
}

export interface NoticesOptions {
  readonly config: NoticesConfig;
  readonly ranked: Ranked;
  readonly fetch: OutgoingFetch;
  /** A clock that never goes back, in milliseconds. */
  readonly steadyNow: () => number;
  readonly log: Log;
}

/** Who leads the running season. */
export function leaderOf(ranked: Ranked, season: number): string | null {
  return ranked.ladder.best(season, 1)[0]?.account ?? null;
}

/**
 * Tells a chat outside the game what goes on in ranked play. The operator's settings name the events, read
 * anew for each. Only this server's own doings are told: what an operator's command decides shows in the
 * ladder alone.
 */
export class Notices {
  private readonly sender: NoticeSender;
  /** When each waiting room was first seen, by relay and room; null once it was told of. */
  private waiting = new Map<string, number | null>();
  private readonly toldWaiting = new Map<string, number>();
  private season: Season | null;

  constructor(private readonly options: NoticesOptions) {
    this.sender = new NoticeSender(options.config.url, options.fetch, options.log);
    this.season = options.ranked.seasons.current();
  }

  /** Looks through the rooms of one relay for a player who waits for anybody to come. */
  rooms(relay: string, rooms: readonly OfficialRoom[]): void {
    const { ranked, steadyNow } = this.options;
    const now = steadyNow();
    const waiting = new Map([...this.waiting].filter(([key]) => !key.startsWith(`${relay} `)));
    for (const [account, at] of this.toldWaiting) {
      if (now - at >= NEXT_WAITING_MS) this.toldWaiting.delete(account);
    }
    for (const { id, state, members, locked, ranked: room } of rooms) {
      if (state !== 'lobby' || members.length !== 1 || locked) continue;
      const key = `${relay} ${id}`;
      const since = this.waiting.get(key);
      waiting.set(key, since === undefined ? now : since);
      if (since === undefined || since === null || now - since < WAIT_BEFORE_NOTICE_MS) continue;
      waiting.set(key, null);
      if (this.toldWaiting.has(room.account)) continue;
      this.toldWaiting.set(room.account, now);
      const { rating, choice } = room;
      const map = choice.kind === 'map' ? choice.mapId : null;
      const name = ranked.players.name(room.account) ?? null;
      this.tell('waiting', (texts) => texts.waiting({ name, rating, relay, map }));
    }
    this.waiting = waiting;
  }

  started(match: Match): void {
    const { players } = this.options.ranked;
    const ratings = match.players.map(({ account }) =>
      shownRating((players.standing(match.season, account) ?? NEWCOMER).rating),
    );
    this.tell('started', (texts) => texts.started(match, ratings));
  }

  /** A match got another state; `leaderBefore` is who led its season until then. */
  ended(match: Match, leaderBefore: string | null): void {
    const winner = match.players.find(({ account }) => account === match.winner);
    const loser = match.players.find(({ account }) => account !== match.winner);
    this.tell('ended', (texts) => {
      if (match.state === 'review') return texts.review(match);
      if (match.state !== 'settled' || winner === undefined || loser === undefined)
        return texts.noResult(match);
      return texts.settled(match, winner, loser);
    });
    const { ranked } = this.options;
    if (match.season !== ranked.seasons.current()?.id) return;
    const [leader] = ranked.ladder.best(match.season, 1);
    if (leader !== undefined && leader.account !== leaderBefore) {
      this.tell('leader', (texts) => texts.leader(leader));
    }
  }

  /** Tells of a season that began since the last look, whoever planned it and in whichever process. */
  seasons(): void {
    const { ranked } = this.options;
    const now = ranked.seasons.current();
    const past = this.season;
    if (now === null || now.id === past?.id) return;
    this.season = now;
    const best: readonly Placed[] = past === null ? [] : ranked.ladder.best(past.id, BEST_OF_SEASON);
    this.tell('season', (texts) => texts.season(now.name, past === null ? null : { name: past.name, best }));
  }

  idle(): Promise<void> {
    return this.sender.idle();
  }

  close(): Promise<void> {
    return this.sender.close();
  }

  private tell(event: RankedNotice, write: (texts: (typeof NOTICE_TEXTS)[NoticeLanguage]) => string): void {
    const { config, ranked } = this.options;
    const content = write(NOTICE_TEXTS[config.language]);
    this.sender.post(async () => {
      const settings = await ranked.settings.current();
      return settings?.notices.includes(event) ? content : null;
    });
  }
}
