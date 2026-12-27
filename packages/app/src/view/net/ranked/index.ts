import type { UiCue } from '@open-northland/audio';
import { formatMessage, messages } from '@open-northland/i18n';
import type { ClockState } from '@open-northland/net-client';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import type { MatchOutcome } from '@open-northland/sim';
import type { SystemConfirmCopy } from '@open-northland/ui/confirm';
import { type CentreNotice, createCentreNotice } from '../../../hud/dom/centre-notice.js';
import type { LinkLostWait } from '../../../hud/dom/network/link-lost-screen.js';
import { type BannerContent, createRankedBanner, holdBanner } from '../../../hud/dom/ranked/banner.js';
import {
  type RankedResultDeps,
  type RankedResultSource,
  rankedResultSource,
} from '../../../hud/dom/ranked/result.js';
import type { WayOut } from '../../../hud/dom/system/menu.js';
import { exitQuestion, rankedExit } from '../../../hud/ranked/exit.js';
import {
  countdownOwed,
  ordersWait,
  type RankedHold,
  rankedHold,
  shortTime,
} from '../../../hud/ranked/hold.js';
import { rankedOutcome, rankedResult } from '../../../hud/ranked/result.js';
import type { MatchSession } from '../../../hud/ranked/session.js';
import { presetAtOrBelow, type RunningGameSpeed } from '../../../hud/tool-panel/game-speed.js';
import type { SpeedChange } from '../../../hud/tool-panel/speed-control.js';

const MS_PER_SECOND = 1000;
/** How long a short notice stands in the middle of the screen. */
const NOTICE_MS = 3500;
/** A refused order says why at most this often. */
const REFUSAL_EVERY_MS = 4000;
/** A world a few ticks behind reaches the end the relay already named; the result waits this long for it. */
const WORLD_END_WAIT_MS = 3000;
/** Right after its verdict the relay says whether that is still to be checked, or what it did to the points.
 *  The result waits this long for it, so it announces no win that is then taken back. */
const RESULT_WAIT_MS = 1000;
/** Once its link is back the relay tells a client within this whether the match still waits for it. */
const RETURN_TOLD_MS = 1000;
/** How often the times on screen are read again. */
const REDRAW_MS = 200;

/** A relayed session's ranked match, as the running game plays it. */
export interface RankedMatchSource extends Omit<RankedResultDeps, 'watchReplay' | 'colourOf'> {
  /** The session's clock. */
  readonly now: () => number;
  readonly clock: () => ClockState | null;
  /** Whether the relay's clock stands until a player is back. */
  readonly clockHeld: () => boolean;
  /** The player whose slow computer the relay holds or slows the clock for; null for nobody. */
  readonly slowNick: () => string | null;
  /** Whether the relay holds the clock until the player's world is loaded and in the present. */
  readonly loads: (nick: string) => boolean;
  /** Ticks this world still has to play to reach the relay's clock. */
  readonly behindTicks: () => number;
  /** The speed the match runs at. */
  readonly speed: number;
  readonly resume: () => void;
  readonly resign: () => void;
  readonly claimWin: () => void;
  readonly keepWaiting: () => void;
  /** Leaves the room and the game, whose view is gone, for the staged replay of a match on `mapId`. */
  readonly playReplay: (mapId: string) => void;
}

export interface RankedMatchDeps {
  readonly source: RankedMatchSource;
  readonly plane: HTMLElement;
  readonly cue: (cue: UiCue) => void;
  /** Whether the relay is heard, and whether this world reached the match's end. */
  readonly linkLost: () => boolean;
  readonly worldEnded: () => boolean;
  readonly watchReplay: () => Promise<string | null>;
  /** Whether this world ran a tick on screen, without which there is nothing to watch again. */
  readonly worldRan: () => boolean;
  /** A seat's colour in the statistics, as CSS writes it. */
  readonly colourOf: (seat: number) => string;
  readonly toMenu: () => void;
  /** The match is over: shows its result. */
  readonly onDecided: (outcome: MatchOutcome) => void;
  /** Whether the result stands open, and what shows it again. */
  readonly resultOpen: () => boolean;
  readonly showResult: () => void;
  readonly setPauseNote: (note: string) => void;
}

/** The rules of a ranked match over the running game: what holds it up, what may be pressed, what leaving
 *  costs and how it ended. */
export interface RankedMatch {
  readonly fixedSpeed: { readonly running: RunningGameSpeed; readonly title: string };
  readonly result: RankedResultSource;
  readonly wayOut: WayOut;
  ordersWait(): boolean;
  /** {@link ordersWait}, having told the player so when it does. */
  refusesOrder(): boolean;
  refusesSpeed(change: SpeedChange): boolean;
  linkLostWait(): LinkLostWait;
  decided(): boolean;
  /** How the match ended for a seat where the ranking knows it, whatever this world came to. */
  outcomeOf(seat: number): MatchOutcome | null;
  /** Once a frame. */
  frame(): void;
  dispose(): void;
}

export function mountRankedMatch(deps: RankedMatchDeps): RankedMatch {
  const { source, cue } = deps;
  const copy = messages().rankedGame;
  const { session, now } = source;
  const banner = createRankedBanner(deps.plane);
  const notice: CentreNotice = createCentreNotice(deps.plane, NOTICE_MS);
  const act = (run: () => void) => (): void => {
    cue('confirm');
    run();
  };
  const actions = {
    resume: act(source.resume),
    takeWin: act(source.claimWin),
    keepWaiting: act(source.keepWaiting),
    showResult: act(deps.showResult),
  };
  const hold = (): RankedHold | null =>
    rankedHold(session(), source.clock(), now(), {
      slowNick: source.slowNick(),
      loads: source.loads,
      behindTicks: source.behindTicks(),
    });
  const waits = (): boolean => ordersWait(session(), source.clock(), source.clockHeld(), now());
  const decided = (): boolean => session().decided !== null;
  let refusedAt = Number.NEGATIVE_INFINITY;
  let resigned = false;
  let shownResult = false;
  let decidedAt: number | null = null;
  /** When the match last waited for this client, whose return is still to be told; null once it is. */
  let awayAt: number | null = null;
  let drawn: {
    readonly session: MatchSession;
    readonly clock: ClockState | null;
    readonly at: number;
  } | null = null;

  const pauseNote = (): string => {
    const left = session().self?.pausesLeft ?? RANKED_PAUSES;
    return left === 0 ? copy.pause.none : formatMessage(copy.pause.left, { left, all: RANKED_PAUSES });
  };
  /** The way back to the result while the player looks at the map. */
  const overBanner = (): BannerContent => ({
    key: 'over',
    title: copy.result.over,
    detail: null,
    seconds: null,
    actions: [{ label: copy.result.show, primary: true, run: actions.showResult }],
  });
  const tellReturn = (): void => {
    const { ownAbsence, resyncing } = session();
    // A slow computer was here all the time, and so was a player whose world is replaced.
    if (deps.linkLost() || (ownAbsence !== null && !resyncing && source.slowNick() === null)) {
      awayAt = now();
      return;
    }
    const { self } = session();
    const held = hold()?.kind;
    if (awayAt === null || self === null || held === 'awaited' || held === 'behind') return;
    if (held !== 'countdown' && now() - awayAt < RETURN_TOLD_MS) return;
    awayAt = null;
    const left = Math.floor(self.awayLeftMs / MS_PER_SECOND);
    const detail =
      left === 0 ? copy.away.ownNoneLeft : formatMessage(copy.away.ownLeft, { time: shortTime(left) });
    notice.show({ title: copy.away.back, detail });
  };
  const settle = (): void => {
    const { decided: end, result } = session();
    if (shownResult || end === null) return;
    const at = now();
    decidedAt ??= at;
    if (end.winner !== null && result === null && at - decidedAt < RESULT_WAIT_MS) return;
    const played = end.reason === 'map' || end.reason === 'defeat';
    if (played && !deps.worldEnded() && at - decidedAt < WORLD_END_WAIT_MS) return;
    shownResult = true;
    banner.show(null);
    notice.show(null);
    const verdict = rankedResult(session(), source.nick)?.verdict;
    deps.onDecided(verdict === 'won' ? 'victory' : verdict === 'lost' ? 'defeat' : 'undecided');
  };

  return {
    fixedSpeed: { running: presetAtOrBelow(source.speed), title: copy.pause.fixedSpeed },
    result: rankedResultSource({
      ...source,
      colourOf: deps.colourOf,
      get watchReplay() {
        return deps.worldRan() ? deps.watchReplay : null;
      },
    }),
    wayOut: {
      label: () => (decided() || resigned ? messages().hud.systemMenuDetails.leaveGame : copy.exit.action),
      ask(): SystemConfirmCopy | null {
        if (decided()) return null;
        return {
          title: copy.exit.title,
          cancel: copy.exit.stay,
          ...exitQuestion(rankedExit(session(), source.slowNick())),
        };
      },
      go(closeMenu) {
        closeMenu();
        // Given up while the opponent is away, the match is still open: a second time leaves the room.
        if (decided() || resigned) {
          deps.toMenu();
          return;
        }
        resigned = true;
        source.resign();
      },
    },
    ordersWait: () => waits(),
    refusesOrder() {
      if (!waits()) return false;
      const at = now();
      if (at - refusedAt >= REFUSAL_EVERY_MS) {
        refusedAt = at;
        notice.show({ title: copy.pause.ordersWait });
      }
      return true;
    },
    refusesSpeed(change) {
      if (change === 'resume') return false;
      const refused =
        change === 'speed' ||
        decided() ||
        countdownOwed(session(), now()) === 'start' ||
        session().self?.pausesLeft === 0;
      if (refused) {
        cue('fail');
        if (change === 'pause' && session().self?.pausesLeft === 0 && !decided())
          notice.show({ title: copy.pause.none });
      }
      return refused;
    },
    linkLostWait() {
      const { self, opponent } = session();
      if (source.clock()?.paused === true) return { waitMs: null, running: copy.away.lostPaused };
      if (opponent?.gaveUp === true)
        return {
          waitMs: self?.awayLeftMs ?? 0,
          running: copy.away.opponentLeft,
          over: copy.away.opponentLeft,
        };
      return { waitMs: self?.awayLeftMs ?? 0, running: copy.away.lostWin, over: copy.away.lostOver };
    },
    decided,
    outcomeOf: (seat) => rankedOutcome(session(), seat),
    frame() {
      const at = now();
      const heard = session();
      const clock = source.clock();
      if (drawn !== null && drawn.session === heard && drawn.clock === clock && at - drawn.at < REDRAW_MS)
        return;
      drawn = { session: heard, clock, at };
      settle();
      if (decided()) {
        banner.show(shownResult && !deps.resultOpen() ? overBanner() : null);
        return;
      }
      tellReturn();
      // The start has its own card, which says what holds it up.
      const held = countdownOwed(heard, at) === 'start' ? null : hold();
      banner.show(held === null ? null : holdBanner(held, actions));
      deps.setPauseNote(pauseNote());
    },
    dispose() {
      banner.dispose();
      notice.dispose();
    },
  };
}
