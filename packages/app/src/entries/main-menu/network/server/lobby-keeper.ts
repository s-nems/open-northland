import type { NetworkConnection } from '../../../../net/connection.js';
import type { Journey, Refusal, Stranded } from './journey.js';
import type { MeasuredRegions, RelayRegion } from './region-pings.js';
import { type Door, type WayIn, wayIntoLobby, wayTo } from './way-in.js';

/** How long a link may stay silent or down before the player goes on in another region. A design value: a dropped
 *  one is tried again after one and after three seconds. */
const LINK_PATIENCE_MS = 4000;
/** How long no relay at all may answer, or the accounts server give no ticket to any, before the player is told. A
 *  design value: a line of their own that fell away for a moment, all regions with it, is mostly back by then. */
const OUTAGE_PATIENCE_MS = 20_000;
/** How long a player does nothing in the lobby of a far region before they go back to the nearest one. A design
 *  value. */
const HOME_AFTER_MS = 5000;
/** How much nearer in ping a region has to be for that. A design value: less is not worth a new connection. */
const HOME_GAIN_MS = 50;
/** What each trip of the last while adds to the time between two of them. Design values: whatever the relays do, the
 *  tickets stay far below the 60 an account gets in ten minutes on all its pages. */
const AWAY_STEP_MS = 5000;
const HOME_STEP_MS = 30_000;
const LATELY_MS = 10 * 60_000;

/** What became of the link under a lobby that stays on the screen. A new object each time that changes. */
export interface LostLink {
  /** Since when, by `performance.now()`. */
  readonly at: number;
  /** The link does not come back by itself: why, null for a reason that is no news to the player, and the door to
   *  try before those of other regions. */
  readonly closed: { readonly why: Refusal | null; readonly first: Door | null } | null;
}

/** The relay the lobby on the screen comes from. */
export interface LobbySource {
  readonly region: RelayRegion;
  /** Null while its link is up. */
  readonly lost: LostLink | null;
  /** A room there waits for the password the player is about to type. */
  readonly asksPassword: boolean;
}

export interface LobbyKeeperDeps {
  readonly regions: MeasuredRegions;
  /** Null while no lobby of the official relays is on the screen, and while the player waits for something they
   *  asked for: that comes first. */
  readonly source: () => LobbySource | null;
  readonly setOut: (way: WayIn) => Journey;
  /** Another relay is there with the lobby. */
  readonly goOnWith: (next: NetworkConnection) => void;
  /** No region lets the player in any more. */
  readonly giveUp: (stranded: Stranded) => void;
}

/** What the keeper is about: a lobby from another region in place of one that fell away, or from the nearest
 *  region in place of a far one. */
interface Errand {
  readonly kind: 'away' | 'home';
  /** Since when the player does nothing. */
  idleSince: number;
  /** The trip under way. */
  journey: Journey | null;
  /** The last trip, on which no region let the player in, and the door it began with. */
  failed: { readonly stranded: Stranded; readonly first: Door | null } | null;
}

/**
 * Changes the relay under the lobby while it stays on the screen: to the nearest other region when its own fell
 * away, and home to the nearest of all after a room elsewhere. The lobby goes on from the old connection until the
 * new one has all of it. What fails here says nothing, unless no region is left.
 */
export function lobbyKeeper({ regions, source, setOut, goOnWith, giveUp }: LobbyKeeperDeps) {
  let errand: Errand | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const awayPace = pace(AWAY_STEP_MS);
  const homePace = pace(HOME_STEP_MS);

  /** The region worth going to from the lobby of `region`. */
  function homeOf(region: RelayRegion): RelayRegion | null {
    const nearest = regions.fastest();
    if (nearest === undefined) return null;
    const [far, near] = [regions.of(region.url), regions.of(nearest.url)];
    return typeof far === 'number' && typeof near === 'number' && far - near >= HOME_GAIN_MS ? nearest : null;
  }
  function drop(): void {
    clearTimeout(timer);
    errand?.journey?.giveUp();
    errand = null;
  }
  /** Whether `at` has come; else it looks again then. */
  function due(at: number): boolean {
    const wait = at - performance.now();
    if (wait > 0) timer = setTimeout(look, wait);
    return wait <= 0;
  }

  /** Goes `way` and tells how it ended without a lobby; null when it has one, or when something else came first. */
  async function go(mine: Errand, way: WayIn): Promise<Stranded | null> {
    mine.journey = setOut(way);
    const arrival = await mine.journey.ended;
    if (errand !== mine) {
      arrival?.connection?.dispose(false);
      return null;
    }
    mine.journey = null;
    if (arrival === null || arrival.connection === null) return arrival;
    drop();
    goOnWith(arrival.connection);
    return null;
  }
  async function goAway(mine: Errand, from: RelayRegion, first: Door | null): Promise<void> {
    awayPace.setOut();
    // A region that dropped the player is no home for a while either.
    homePace.setOut();
    // Its last ping would still make it the nearest, to go home to or to make a room in.
    void regions.again(from.url);
    const way = wayIntoLobby(regions, () => first, first === null ? [from.url] : []);
    const stranded = await go(mine, way);
    if (stranded === null) return;
    mine.failed = { stranded, first };
    look();
  }
  async function goHome(mine: Errand, home: RelayRegion): Promise<void> {
    homePace.setOut();
    if ((await go(mine, wayTo({ url: home.url, known: false }))) !== null) look();
  }

  /** Does what is to be done by now; to be called after every change that may matter to it. */
  function look(): void {
    clearTimeout(timer);
    const now = source();
    const lost = now?.lost ?? null;
    const home = now === null || lost !== null ? null : homeOf(now.region);
    if (now === null || (lost === null && home === null)) {
      drop();
      return;
    }
    const kind = lost === null ? 'home' : 'away';
    if (errand?.kind !== kind) {
      drop();
      errand = { kind, idleSince: performance.now(), journey: null, failed: null };
    }
    const mine = errand;
    if (mine === null || mine.journey !== null) return;
    if (home !== null) {
      if (now.asksPassword) mine.idleSince = performance.now();
      if (due(Math.max(mine.idleSince + HOME_AFTER_MS, homePace.next()))) void goHome(mine, home);
      return;
    }
    if (lost === null) return;
    const first = lost.closed?.first ?? null;
    // The relay may be back and want a ticket only after the others were tried.
    if (mine.failed !== null && (first === null || first === mine.failed.first)) {
      const { stranded } = mine.failed;
      const until = lost.at + OUTAGE_PATIENCE_MS;
      if (stranded.noTicket && performance.now() < until) {
        if (due(Math.min(awayPace.next(), until))) void goAway(mine, now.region, first);
        return;
      }
      if (lost.closed === null && !stranded.stale && !due(until)) return;
      drop();
      giveUp(stranded);
      return;
    }
    const since = lost.closed === null ? lost.at + LINK_PATIENCE_MS : lost.at;
    if (due(Math.max(since, awayPace.next()))) void goAway(mine, now.region, first);
  }
  const stopPings = regions.subscribe(look);

  return {
    look,
    /** The player does something in the lobby, which then waits with a trip home. One under way goes on: the lobby
     *  stays the same under their hands. */
    touched(): void {
      if (errand !== null) errand.idleSince = performance.now();
    },
    dispose(): void {
      stopPings();
      drop();
    },
  };
}

/** Spaces trips out: the more of them there were lately, the longer the next one waits after the last. */
function pace(stepMs: number) {
  let trips: readonly number[] = [];
  const lately = (): readonly number[] => trips.filter((at) => performance.now() - at < LATELY_MS);
  return {
    setOut(): void {
      trips = [performance.now(), ...lately()];
    },
    /** When the next one may set out. */
    next(): number {
      const last = lately()[0] ?? Number.NEGATIVE_INFINITY;
      return last + lately().length * stepMs;
    },
  };
}
