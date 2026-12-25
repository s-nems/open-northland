import type { NetworkConnection } from '../../../../net/connection.js';
import type { Journey, Refusal, Stranded } from './journey.js';
import { type MeasuredRegions, REMEASURE_MS, type RelayRegion } from './region-pings.js';
import { type Door, type WayIn, wayIntoLobby, wayTo } from './way-in.js';

/** How long a link may stay silent or down before the player goes on in another region. A design value: a dropped
 *  one is tried again after one and after three seconds. */
const LINK_PATIENCE_MS = 4000;
/** How long no relay at all may answer before the player is told. A design value: a line of their own that fell
 *  away for a moment, all regions with it, is mostly back by then. */
const OUTAGE_PATIENCE_MS = 20_000;
/** How long a player does nothing in the lobby of a far region before they go back to the nearest one. A design
 *  value. */
const HOME_AFTER_MS = 5000;
/** How much nearer in ping a region has to be for that. A design value: less is not worth a new connection. */
const HOME_GAIN_MS = 50;

/** What became of the link under a lobby that stays on the screen. */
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
  since: number;
  journey: Journey | null;
  timer?: ReturnType<typeof setTimeout>;
  /** No other region let the player in. */
  stranded: Stranded | null;
}

/**
 * Changes the relay under the lobby while it stays on the screen: to the nearest other region when its own fell
 * away, and home to the nearest of all after a room elsewhere. The lobby goes on from the old connection until the
 * new one has all of it. What fails here says nothing, unless no region is left.
 */
export function lobbyKeeper({ regions, source, setOut, goOnWith, giveUp }: LobbyKeeperDeps) {
  let errand: Errand | null = null;
  let homeNotBefore = Number.NEGATIVE_INFINITY;

  /** The region worth going to from the lobby of `region`. */
  function homeOf(region: RelayRegion): RelayRegion | null {
    const nearest = regions.fastest();
    if (nearest === undefined) return null;
    const [far, near] = [regions.of(region.url), regions.of(nearest.url)];
    return typeof far === 'number' && typeof near === 'number' && far - near >= HOME_GAIN_MS ? nearest : null;
  }
  function drop(): void {
    clearTimeout(errand?.timer);
    errand?.journey?.giveUp();
    errand = null;
  }
  /** Whether `mine` has to wait no longer; else it looks again at `at`. */
  function due(mine: Errand, at: number): boolean {
    const wait = at - performance.now();
    clearTimeout(mine.timer);
    if (wait > 0) mine.timer = setTimeout(look, wait);
    return wait <= 0;
  }

  /** Goes `way` and tells how it ended without a lobby; null when it has one, or when something else came first. */
  async function go(mine: Errand, way: WayIn): Promise<Stranded | null> {
    mine.journey = setOut(way);
    const arrival = await mine.journey.ended;
    if (errand !== mine) {
      arrival?.connection?.dispose();
      return null;
    }
    if (arrival === null || arrival.connection === null) return arrival;
    errand = null;
    goOnWith(arrival.connection);
    return null;
  }
  async function goAway(mine: Errand, from: RelayRegion, first: Door | null): Promise<void> {
    // Its last ping would still make it the nearest, to go home to or to make a room in.
    void regions.again(from.url);
    mine.stranded = await go(
      mine,
      wayIntoLobby(regions, () => first, first === null ? [from.url] : []),
    );
    if (mine.stranded !== null) look();
  }
  async function goHome(mine: Errand, home: RelayRegion): Promise<void> {
    if ((await go(mine, wayTo({ url: home.url, known: false }))) === null) return;
    homeNotBefore = performance.now() + REMEASURE_MS;
    drop();
    look();
  }

  /** Does what is to be done by now; to be called after every change that may matter to it. */
  function look(): void {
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
      errand = { kind, since: performance.now(), journey: null, stranded: null };
    }
    const mine = errand;
    if (mine === null) return;
    if (home !== null) {
      if (now.asksPassword) mine.since = performance.now();
      if (mine.journey === null && due(mine, Math.max(mine.since + HOME_AFTER_MS, homeNotBefore)))
        void goHome(mine, home);
      return;
    }
    if (lost === null) return;
    const { stranded } = mine;
    if (stranded !== null) {
      const hopeless = lost.closed !== null || stranded.stale;
      if (!hopeless && !due(mine, lost.at + OUTAGE_PATIENCE_MS)) return;
      drop();
      giveUp(stranded);
    } else if (mine.journey === null && (lost.closed !== null || due(mine, lost.at + LINK_PATIENCE_MS)))
      void goAway(mine, now.region, lost.closed?.first ?? null);
  }
  const stopPings = regions.subscribe(look);

  return {
    look,
    /** The player does something in the lobby: it changes under nobody's hands without need. */
    touched(): void {
      if (errand?.kind !== 'home') return;
      drop();
      look();
    },
    dispose(): void {
      stopPings();
      drop();
    },
  };
}
