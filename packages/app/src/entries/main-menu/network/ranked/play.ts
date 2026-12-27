import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import {
  type RankedConfigAnswer,
  type RankedRelay,
  type RankedStanding,
  rankedRelayAt,
} from '@open-northland/data';
import type { RelayClientView } from '@open-northland/net-client';
import { reportDialog } from '../../ranking/matches/report-dialog.js';
import type { MatchDesk } from './room/match.js';
import { type RoomNews, roomNews } from './room/news.js';

/** How often the accounts server is asked again while it is out of reach or ranked games are closed. */
const ASK_AGAIN_MS = 15_000;
/** How long a browser may answer from what it kept, as the server allows, and a little over. */
const STALE_ANSWER_MS = 11_000;

/** Whether this player can play ranked games here now, and what keeps them from it. */
export type RankedStatus = 'open' | 'asking' | 'closed' | 'unreachable' | 'notHere';

export interface OwnRanking {
  readonly account: string;
  readonly name: string;
  /** Null before the first settled match of the season. */
  readonly standing: RankedStanding | null;
}

interface Relay extends Pick<RelayClientView, 'offersRanked' | 'officialRelay'> {
  /** The address this page is connected to. */
  readonly url: string;
}

/** The accounts server's word as this page last heard it: `asking` before the first answer, `silent` when
 *  none came. */
type Heard =
  | { readonly kind: 'asking' }
  | { readonly kind: 'silent' }
  | { readonly kind: 'told'; readonly open: boolean };

/** The relay and the player both need the accounts server, so either of them out of its reach stops ranked
 *  games. A relay that is not among `official`, null until the server named them, never has any: anybody can
 *  run one that says it does. */
export function rankedStatus(
  relay: Relay | null,
  heard: Heard,
  official: readonly RankedRelay[] | null,
): RankedStatus {
  if (relay === null) return 'asking';
  if (relay.officialRelay === null) return 'notHere';
  if (official !== null && rankedRelayAt(official, relay.url) === null) return 'notHere';
  if (heard.kind === 'silent') return 'unreachable';
  if (heard.kind === 'told' && !heard.open) return 'closed';
  if (official === null) return 'asking';
  if (relay.offersRanked) return 'open';
  return heard.kind === 'asking' ? 'asking' : 'unreachable';
}

export interface RankedPlayDeps {
  readonly api: Pick<RankedApi, 'config' | 'profile' | 'matches' | 'match' | 'report'>;
  readonly account: Pick<PlayerAccount, 'id' | 'name' | 'signedIn' | 'subscribe'>;
  readonly relay: () => Relay | null;
  /** The status, the settings or the player's own standing moved. */
  readonly onChanged: () => void;
}

/** What the multiplayer screen knows of ranked play beside the relay's word: the season, its maps and
 *  nations, and where the player stands. Asked for as the hall shows, and by a ranked room that waits. */
export function rankedPlay({ api, account, relay, onChanged }: RankedPlayDeps) {
  let heard: Heard = { kind: 'asking' };
  let config: RankedConfigAnswer | null = null;
  let own: OwnRanking | null | undefined;
  let turn = 0;
  let ownTurn = 0;
  /** The rounds of questions still under way. */
  let asking = 0;
  /** Whom `own` was asked for last. */
  let asked = '';
  let shown = false;
  let answered = false;
  let disposed = false;
  let offered: boolean | null = null;
  let later: ReturnType<typeof setTimeout> | undefined;
  /** Where others stand in the season, by their account; null while that is asked, and without a match in it. */
  const places = new Map<string, number | null>();
  const status = (): RankedStatus => rankedStatus(relay(), heard, config?.relays ?? null);

  /** Asks for the config, for the hall or a room, and keeps the answer unless it was asked for again meanwhile.
   *  Null when none came. */
  async function askConfig(): Promise<RankedConfigAnswer | null> {
    const mine = ++turn;
    const answer = await api.config();
    const told = answer.ok ? answer.value : null;
    if (mine !== turn) return told;
    answered = true;
    if (answer.ok) {
      config = answer.value;
      heard = { kind: 'told', open: answer.value.open };
    } else if (answer.error.error === 'unreachable' || answer.error.error === 'internal')
      heard = { kind: 'silent' };
    // Told to ask less often, the page goes on with what it knew.
    onChanged();
    return told;
  }
  async function askPlace(of: string): Promise<void> {
    places.set(of, null);
    const answer = await api.profile(of, {});
    if (disposed || !answer.ok) return;
    places.set(of, answer.value.standing?.place ?? null);
    onChanged();
  }
  const whoseOwn = (): string => `${account.id} ${account.name}`;
  async function askOwn(): Promise<void> {
    const mine = ++ownTurn;
    // What is known of one player says nothing of the next.
    if (asked !== whoseOwn()) own = undefined;
    asked = whoseOwn();
    // A player who never had an account here costs the server no question.
    const known = account.name === null ? null : await account.signedIn();
    if (mine !== ownTurn) return;
    if (known !== null && !known.ok) return;
    const player = known?.value ?? null;
    if (player === null) {
      own = null;
      onChanged();
      return;
    }
    const answer = await api.profile(player.id, {});
    if (mine !== ownTurn || !answer.ok) return;
    own = { account: player.id, name: player.name, standing: answer.value.standing };
    onChanged();
  }
  /** The peace on `mapId`, which may have a length of its own. */
  function peaceMinutes(mapId: string | null): number | undefined {
    const settings = config?.settings;
    return settings?.pool.find(({ map }) => map === mapId)?.peaceMinutes ?? settings?.peaceMinutes;
  }
  /** Asks for the config, and for where the player stands, which is left as it is known unless `afresh`. */
  async function ask(afresh = true): Promise<void> {
    asking++;
    await Promise.all([askConfig(), afresh || own === undefined ? askOwn() : null]);
    asking--;
  }
  /** Where the player stands is missing, or whether there are games; at the entry the list of the official relays
   *  is all there is to know of those. */
  function waits(): boolean {
    const now = status();
    if (now === 'notHere') return false;
    return own === undefined || (relay() === null ? heard.kind !== 'told' : now !== 'open');
  }
  const timer = setInterval(() => {
    // An answer may take longer than this, and another question would make it the answer to an old one.
    if (shown && asking === 0 && waits()) void ask(false);
  }, ASK_AGAIN_MS);
  // The account also tells its listeners when the server confirmed whom this page took the player for.
  const unsubscribe = account.subscribe(() => {
    if (shown && whoseOwn() !== asked) void askOwn();
  });
  return {
    status,
    get config(): RankedConfigAnswer | null {
      return config;
    },
    /** Whether the accounts server was asked what the config says, with an answer or without. */
    get answered(): boolean {
      return answered;
    },
    /** The official relays beside those this build knows, none until the accounts server named them. */
    get relays(): readonly RankedRelay[] {
      return config?.relays ?? [];
    },
    /** Null for a player who is not signed in, undefined while that is not known. */
    get own(): OwnRanking | null | undefined {
      return own;
    },
    /** Where the player of `account` stands in the season, asked for once; null while that is not known, and for one
     *  without a match in it. */
    placeOf(account: string): number | null {
      if (!places.has(account)) void askPlace(account);
      return places.get(account) ?? null;
    },
    peaceMinutes,
    /** Asks about a match of this player's that is over. */
    desk: {
      async match(id) {
        const asked = await api.match(id);
        return asked.ok ? asked.value.match : null;
      },
      report: (id, player, sent) => reportDialog(api, id, player, sent),
    } satisfies MatchDesk as MatchDesk,
    /** What to follow beside a room this player waits in. */
    news: (onNews: () => void): RoomNews => roomNews({ api, askConfig, onChanged: onNews }),
    /** The hall is on the screen, with the points as they are after whatever was played, or it is not. */
    show(on: boolean): void {
      if (on && !shown) {
        shown = true;
        places.clear();
        void ask();
      }
      shown = on;
    },
    /** A refused ticket told it sooner than the next question would. */
    heardShut(why: 'closed' | 'unreachable'): void {
      heard = why === 'closed' ? { kind: 'told', open: false } : { kind: 'silent' };
      onChanged();
    },
    /** The relay said again whether it takes ranked rooms. */
    relayChanged(): void {
      const offers = relay()?.offersRanked ?? null;
      if (offers === offered) return;
      // The player comes from the entry, where the accounts server was asked a moment ago or still is.
      const first = offered === null && heard.kind !== 'silent';
      // An answer from before the relay stopped would blame the wrong server for it.
      const stopped = offered === true && offers === false;
      offered = offers;
      clearTimeout(later);
      if (stopped) {
        // What a refused ticket told a moment ago stands.
        if (heard.kind === 'told' && heard.open) heard = { kind: 'asking' };
        later = setTimeout(() => {
          if (shown) void ask();
        }, STALE_ANSWER_MS);
      } else if (shown && !first) void ask();
      onChanged();
    },
    dispose(): void {
      disposed = true;
      turn++;
      ownTurn++;
      shown = false;
      clearInterval(timer);
      clearTimeout(later);
      unsubscribe();
    },
  };
}
export type RankedPlay = ReturnType<typeof rankedPlay>;
