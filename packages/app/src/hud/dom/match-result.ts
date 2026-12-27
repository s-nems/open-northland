import { isReportDialog } from '@open-northland/client-shell/diag/report/dialog';
import { messages } from '@open-northland/i18n';
import type { MatchOutcome, MatchRank, SimEvent } from '@open-northland/sim';
import { createSystemConfirm, type SystemConfirmCopy } from '@open-northland/ui/confirm';
import { isTypingTarget } from '@open-northland/ui/hotkeys';
import { button, element } from '@open-northland/ui/parts/dom';
import type { HudPlane } from '@open-northland/ui/root';
import { numberedSeat } from '@open-northland/world/game/match/seat-names';
import { cancelOpenChoices } from './choice-window.js';
import {
  createResultWindow,
  type ResultFlexiblePart,
  type ResultHead,
  resultFacts,
} from './match-result-window.js';
import type { RankedResultSource } from './ranked/result.js';

export interface MatchResultDeps {
  /** The seat this client plays, whose row the ranking marks; null for an observer, who plays none. */
  readonly localPlayer: number | null;
  readonly sharedClock?: boolean;
  /** Defer victory until `finish`, after the script's unlocks have persisted. */
  readonly scriptedEnding?: boolean;
  /** A goal table's ranking, winners first, read when the window opens; empty shows no list. */
  readonly ranking?: () => readonly MatchRank[];
  /** The roster's authored seat name; absent, the list numbers the seat. */
  readonly seatNameOf?: ((player: number) => string | undefined) | undefined;
  /** The nick of the person who played the seat in a shared game, preferred over the seat's name. */
  readonly playerNickOf?: ((player: number) => string | undefined) | undefined;
  readonly hud: Pick<HudPlane, 'element' | 'currentScale'>;
  readonly pause: () => void;
  readonly resume: () => void;
  readonly onOpen: () => void;
  readonly setCameraSuspended: (suspended: boolean) => void;
  readonly onQuit: () => void;
  readonly onContinue: () => void;
  /** Opens the load page from a defeat; `back` shows the result again when it closes without loading. */
  readonly onLoad?: (back: () => void) => void;
  /** Starts over from a defeat, as a new match. */
  readonly playAgain?: ReplayOffer;
  /** Records this session's replay on its own. Wired only for a session that keeps one, so a
   *  playback records nothing, and a ranked match keeps its own as the relay ends it. */
  readonly recordReplay?: () => Promise<'saved' | 'failed'>;
  /** Whether the viewer of a shared game still holds a seat: closing the window keeps playing with it. */
  readonly holdsSeat?: () => boolean;
  /** The match's statistics, read each time the window opens. */
  readonly summary?: MatchSummarySource;
  /** A ranked match's part, over the statistics, which leaves nothing to play on. The relay's verdict names the
   *  window, and `finish` alone opens it: the world's own verdicts and its mission book do not count. */
  readonly ranked?: RankedResultSource;
  /** The chat of a shared game, asked each time the window opens; null where nobody talks. */
  readonly chat?: () => ResultChat | null;
  /** False where the page holds no world to look on at: the window then stands until the player leaves. */
  readonly worldBehind?: boolean;
}

/** Where the chat stands while the result does. */
export interface ChatDock {
  readonly place: HTMLElement;
  /** What takes the keys once the line closes. */
  readonly rest: HTMLElement;
}

/** The game's own chat, as the result window takes it in. */
export interface ResultChat {
  /** Moves the log and the line, open or not, to the result's place for them; null puts them back over the
   *  game. */
  dock(dock: ChatDock | null): void;
  /** True while the line is open, whatever has the keys. */
  typing(): boolean;
  /** Opens the line under the player's keys, where somebody hears it. */
  open(): void;
  /** Puts the open line away; false when none is. */
  close(): boolean;
}

/** What the result window shows of the match's statistics while it is open. */
export interface MatchSummary extends ResultFlexiblePart {
  /** The map and the game time; null where neither is known. */
  readonly caption: string | null;
  /** Controls that follow the ways out. */
  readonly actions: readonly HTMLElement[];
  /** The ranking list stands under it, as while the match goes on for others the summary holds only the
   *  viewer's own line. */
  readonly withRanking: boolean;
  /** Once a frame of a ranked match: whom it calls the winner may change while the window is open. */
  refresh(): void;
  dispose(): void;
}

/** What the window says of the match now, for the picture a summary saves. */
export interface ShownResult extends Pick<ResultHead, 'title' | 'facts'> {
  /** The players' ranking points; empty where the match is not a ranked one. */
  readonly score: string;
}

export type MatchSummarySource = (open: {
  readonly shown: () => ShownResult;
  /** The window, whose controls' tooltips the summary shows. */
  readonly surface: HTMLElement;
}) => MatchSummary | null;

/** A fresh start, as a new match of the map being played, or of the sub-mission being played. */
export interface ReplayOffer {
  readonly scope: 'thisMap' | 'subMission';
  readonly start: () => void;
}

/** The question that stands before `offer` starts. */
export function replayQuestion(offer: ReplayOffer): string {
  const copy = messages().hud;
  return offer.scope === 'subMission' ? copy.playAgainSubMissionConfirm : copy.playAgainConfirm;
}

/** What may hold the result window back: a lost link owns the page until it returns, and the
 *  mission book is read first, so a closing briefing comes before the verdict. */
export type MatchResultSuspender = 'linkLost' | 'missionBook' | 'film';

export interface MatchResultOverlay {
  onEvents(events: readonly SimEvent[]): void;
  announce(outcome: MatchOutcome): void;
  /** Every seat a person plays has its verdict while the match goes on, shown once: `outcome` is the
   *  viewer's own, `undecided` for a watcher. */
  playersDecided(outcome: MatchOutcome): void;
  finish(outcome: MatchOutcome): void;
  isOpen(): boolean;
  /** Whether a result has been shown, which {@link reopen} shows again. */
  hasShown(): boolean;
  /** Show the last result again, as the statistics window's summary button does. */
  reopen(): void;
  /** Show the match as it stands, with a way back alone: a spectator's look at any time. It decides,
   *  records and offers nothing, and {@link reopen} never shows it again. */
  peek(): void;
  /** Retain the result without showing it while any suspender holds it. */
  setSuspended(by: MatchResultSuspender, suspended: boolean): void;
  /** Once a frame: what a ranked match's part shows moves while the window is open. */
  refresh(): void;
  dispose(): void;
}

/** Whether a script's `Exit` is ignored because the player plays on past a verdict: always on a shared
 *  clock, and after any verdict except a victory the map's script ends itself. */
export function keepsPlayingAfterResult(
  outcome: MatchOutcome,
  sharedClock: boolean,
  scriptEndsVictory: boolean,
): boolean {
  if (sharedClock) return true;
  if (outcome === 'victory') return !scriptEndsVictory;
  return outcome === 'defeat';
}

/** A window shown: its verdict, whether the match is over for good, and whether it is a spectator's
 *  look before any verdict. */
interface Shown {
  readonly verdict: MatchOutcome;
  readonly terminal: boolean;
  readonly peek: boolean;
}

function matchResultState() {
  let shown = false;
  let playersShown = false;
  let finished = false;
  return {
    announce(outcome: MatchOutcome): boolean {
      if (shown || finished || outcome === 'undecided') return false;
      shown = true;
      return true;
    },
    playersDecided(): boolean {
      if (playersShown || finished) return false;
      playersShown = true;
      return true;
    },
    finish(): boolean {
      if (finished) return false;
      finished = true;
      return true;
    },
  };
}

function matchResultActions(shared: boolean, terminal: boolean) {
  return { pause: !shared, confirmQuit: !terminal };
}

/** The players of a match that others still play, winners first. */
function rankingList(
  ranking: readonly MatchRank[],
  { localPlayer, playerNickOf, seatNameOf }: MatchResultDeps,
): HTMLElement {
  const copy = messages().hud;
  const list = element('ol', 'on-result__ranking');
  list.setAttribute('aria-label', copy.matchRankingTitle);
  ranking.forEach(({ player, outcome }, index) => {
    const row = element('li', 'on-result__rank');
    if (player === localPlayer) row.dataset.local = 'true';
    row.dataset.outcome = outcome;
    const cell = (className: string, text: string): void => {
      const node = element('span', className);
      node.textContent = text;
      row.append(node);
    };
    cell('on-result__rank-no', `${index + 1}.`);
    cell('on-result__rank-name', playerNickOf?.(player) ?? seatNameOf?.(player) ?? numberedSeat(player));
    cell('on-result__rank-verdict', outcome === 'victory' ? copy.matchRankWon : copy.matchRankLost);
    list.append(row);
  });
  return list;
}

/** The result is permanent; dismissing its window returns to local play, to a shared game the viewer's seat
 *  plays on in, or to a shared spectator view. */
export function createMatchResultOverlay(deps: MatchResultDeps): MatchResultOverlay {
  const state = matchResultState();
  let close: (() => void) | null = null;
  let refresh: (() => void) | null = null;
  const suspenders = new Set<MatchResultSuspender>();
  let current: Shown | null = null;
  let lastShown: Shown | null = null;
  // The result set aside while the load page is open; cleared when anything else replaces it.
  let awayToLoad: Shown | null = null;
  /** True from the moment the auto capture starts, so a re-shown result never starts a second one
   *  while the first recording is still assembling. */
  let autoStarted = false;
  const hide = (): void => {
    close?.();
    current = null;
    awayToLoad = null;
  };

  const show = (verdict: MatchOutcome, terminal = false, peek = false): void => {
    hide();
    current = { verdict, terminal, peek };
    if (!peek) lastShown = current;
    if (suspenders.size > 0) return;
    deps.onOpen();
    cancelOpenChoices();
    const scope = new AbortController();
    const actions = matchResultActions(deps.sharedClock === true, terminal);
    const copy = messages().hud;
    const ranked = peek ? null : (deps.ranked?.open() ?? null);
    const chat = deps.chat?.() ?? null;
    // A spectator watches, a shared game's seat or a recording's viewer alike.
    const watching = deps.sharedClock === true || deps.localPlayer === null;
    const plainTitle = peek
      ? copy.matchPeekTitle
      : verdict === 'victory'
        ? copy.matchWonTitle
        : verdict === 'defeat'
          ? copy.matchLostTitle
          : copy.matchFinishedTitle;
    // A title without a verdict says by itself that the match is over.
    const plainEnding = terminal && verdict !== 'undecided' ? copy.matchFinishedDetail : null;
    const plainAside = watching && !peek ? copy.matchWatchHint : null;
    const previousFocus = document.activeElement;
    if (actions.pause) deps.pause();
    deps.setCameraSuspended(true);

    const view = createResultWindow(deps.hud, copy.matchContinue);
    const headNow = (): ResultHead =>
      ranked === null
        ? {
            title: plainTitle,
            outcome: verdict,
            facts: resultFacts([plainEnding, summary?.caption ?? null]),
            aside: plainAside,
          }
        : ranked.head(summary?.caption ?? null);
    const shown = (): ShownResult => ({ ...headNow(), score: ranked?.score() ?? '' });
    const summary = deps.summary?.({ shown, surface: view.element }) ?? null;
    if (ranked !== null) view.content.append(ranked.players);
    if (summary !== null) view.content.append(summary.element);
    const ranking = deps.ranking?.() ?? [];
    if (ranked === null && (summary === null || summary.withRanking) && ranking.length > 0)
      view.content.append(rankingList(ranking, deps));
    const confirm = createSystemConfirm(view.plane);
    const wayOf = (label: string, click: () => void): HTMLButtonElement => {
      const way = button('on-button');
      way.textContent = label;
      way.addEventListener('click', click, { signal: scope.signal });
      return way;
    };
    const dismiss = (): void => {
      deps.onContinue();
      hide();
    };
    const lookOn = wayOf(
      ranked !== null ? messages().rankedGame.result.map : watching ? copy.matchWatch : copy.matchContinue,
      dismiss,
    );
    const leave = (ask: Omit<SystemConfirmCopy, 'cancel'>, go: () => void): void => {
      if (!actions.confirmQuit) {
        hide();
        go();
        return;
      }
      void confirm.open({ ...ask, cancel: copy.systemMenuDetails.cancel }).then((confirmed) => {
        if (!confirmed || scope.signal.aborted) return;
        hide();
        go();
      });
    };
    const quit = wayOf(ranked !== null ? messages().rankedGame.result.toGames : copy.returnToMenu, () =>
      leave(
        { title: copy.returnToMenu, message: copy.quitConfirm, confirm: copy.quitConfirmYes },
        deps.onQuit,
      ),
    );
    // A shared game runs on behind the window; its seat keeps playing, and only watching gives it up.
    const keepPlaying = ranked === null && watching && deps.holdsSeat?.() === true ? hide : null;
    const looksOn = deps.worldBehind !== false;
    const ways: HTMLElement[] = [];
    if (ranked !== null) ways.push(quit, ...ranked.actions);
    if (keepPlaying !== null) ways.push(wayOf(copy.matchContinue, keepPlaying));
    if (looksOn) ways.push(lookOn);
    const playAgain = peek ? undefined : deps.playAgain;
    if (playAgain !== undefined && verdict === 'defeat') {
      ways.push(
        wayOf(copy.playAgain, () =>
          leave(
            { title: copy.playAgain, message: replayQuestion(playAgain), confirm: copy.playAgain },
            playAgain.start,
          ),
        ),
      );
    }
    const onLoad = peek ? undefined : deps.onLoad;
    if (onLoad !== undefined && verdict === 'defeat') {
      ways.push(
        wayOf(copy.loadGame, () => {
          const away = { verdict, terminal, peek };
          hide();
          awayToLoad = away;
          onLoad(() => {
            if (awayToLoad !== away) return;
            awayToLoad = null;
            show(away.verdict, away.terminal);
          });
        }),
      );
    }
    // The match records itself once, at the first decisive result the window shows. A session that
    // keeps playing records again when its player leaves to the menu, into the same slot, so the
    // recording outlives the result the way the session does.
    if (deps.recordReplay !== undefined && !autoStarted && verdict !== 'undecided' && !peek) {
      autoStarted = true;
      void deps.recordReplay();
    }
    if (ranked === null && !peek) ways.push(quit);
    const [primary] = ways;
    primary?.classList.add('on-button--primary');
    view.actions.append(...ways, ...(summary?.actions ?? []));
    if (ranked !== null) {
      const aside = element('div', 'on-result__actions-aside');
      aside.append(...ranked.aside);
      view.actions.append(aside);
      view.foot.prepend(ranked.problem);
    }
    document.body.append(view.backdrop);
    chat?.dock({ place: view.makeChatPlace(), rest: view.element });
    const inert = new Map<HTMLElement, boolean>();
    for (const child of document.body.children) {
      if (child instanceof HTMLElement && child !== view.backdrop && !isReportDialog(child)) {
        inert.set(child, child.inert);
        child.inert = true;
      }
    }
    view.setHead(headNow());
    refresh = () => {
      if (ranked === null) return;
      ranked.refresh();
      summary?.refresh();
      view.setHead(headNow());
    };
    close = () => {
      close = null;
      refresh = null;
      scope.abort();
      summary?.dispose();
      ranked?.dispose();
      confirm.cancel();
      for (const [element, prior] of inert) element.inert = prior;
      chat?.dock(null);
      view.dispose();
      deps.setCameraSuspended(false);
      if (actions.pause) deps.resume();
      // Over a shared game Enter opens the chat again, and presses no button of the HUD.
      if (chat !== null && (chat.typing() || !isTypingTarget(previousFocus))) return;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
    /** Gives the keys to nothing in the window, or back to the line somebody has open. */
    const restKeys = (): void => {
      if (chat?.typing() === true) chat.open();
      else view.element.focus({ preventScroll: true });
    };
    document.addEventListener(
      'keydown',
      (event) => {
        // A window opened over the result, such as the report of a player, has the keys.
        if (document.querySelector('dialog[open]') !== null) return;
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          if (confirm.isOpen()) confirm.cancel();
          else if (chat?.close() !== true && looksOn) (keepPlaying ?? dismiss)();
        } else if (event.key === 'Enter') {
          // A button somebody went to by the keys keeps its Enter.
          const free = event.target === view.element || event.target === document.body;
          if (chat === null || !free || event.repeat || confirm.isOpen()) return;
          event.preventDefault();
          chat.open();
        } else if (event.key === 'Tab') {
          const panel = view.plane.querySelector('.on-system-confirm [role="alertdialog"]') ?? view.element;
          const stops = [
            ...panel.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]'),
          ].filter((stop) => stop.closest('[hidden]') === null);
          const first = stops[0];
          const last = stops.at(-1);
          const at = document.activeElement;
          const within = at !== panel && panel.contains(at);
          if (event.shiftKey && (at === first || !within)) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && (at === last || !within)) {
            event.preventDefault();
            first?.focus();
          }
        }
      },
      { signal: scope.signal },
    );
    // Pressed with the mouse a button takes no keys, so that Enter goes on opening the chat. Before the button
    // acts: a window it opens gives the keys back to what had them.
    if (chat !== null)
      view.element.addEventListener(
        'click',
        ({ detail }) => {
          if (detail > 0 && view.element.contains(document.activeElement)) restKeys();
        },
        { capture: true, signal: scope.signal },
      );
    view.open(summary);
    // The rest of what somebody is typing presses no button, and neither does the Enter that opens the chat.
    if (chat !== null || isTypingTarget(previousFocus)) restKeys();
    else primary?.focus();
  };

  const announce = (outcome: MatchOutcome): void => {
    if (deps.ranked !== undefined) return;
    if (deps.sharedClock && outcome === 'victory') return;
    if (deps.scriptedEnding === true && outcome === 'victory') return;
    if (state.announce(outcome)) show(outcome);
  };
  return {
    onEvents(events): void {
      for (const event of events) {
        if (event.kind !== 'playerWon' && event.kind !== 'playerDefeated') continue;
        // A script's announcement before a goal table decides is its jingle alone: the window waits
        // for the table's verdict, whose check also decides the seats the ranking lists beside it.
        if (event.player !== deps.localPlayer || event.scripted === true) continue;
        const won = event.kind === 'playerWon';
        if (deps.sharedClock && won) continue;
        announce(won ? 'victory' : 'defeat');
        return;
      }
    },
    announce,
    playersDecided(outcome): void {
      if (deps.ranked === undefined && state.playersDecided()) show(outcome);
    },
    finish(outcome): void {
      if (state.finish()) show(outcome, true);
    },
    isOpen: () => close !== null,
    hasShown: () => lastShown !== null,
    reopen(): void {
      if (close === null && lastShown !== null) show(lastShown.verdict, lastShown.terminal);
    },
    peek(): void {
      // A held result waits for its own showing; a look would replace it.
      if (close === null && suspenders.size === 0) show('undecided', false, true);
    },
    setSuspended(by, next): void {
      if (suspenders.has(by) === next || (by === 'missionBook' && deps.ranked !== undefined)) return;
      if (next) suspenders.add(by);
      else suspenders.delete(by);
      if (next) close?.();
      else if (suspenders.size === 0 && current !== null)
        show(current.verdict, current.terminal, current.peek);
    },
    refresh: () => refresh?.(),
    dispose: hide,
  };
}
