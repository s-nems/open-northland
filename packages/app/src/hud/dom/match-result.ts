import { isReportDialog } from '@open-northland/client-shell/diag/report/dialog';
import { messages } from '@open-northland/i18n';
import type { MatchOutcome, MatchRank, SimEvent } from '@open-northland/sim';
import { createSystemConfirm, type SystemConfirmCopy } from '@open-northland/ui/confirm';
import { GLYPH } from '@open-northland/ui/icons';
import type { PlaneSize } from '@open-northland/ui/layout/plane-size';
import { createHudPlane, type HudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';
import { numberedSeat } from '@open-northland/world/game/match/seat-names';
import { cancelOpenChoices } from './choice-window.js';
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
  /** How the match ended, once a window says that it is over; null leaves it at that. */
  readonly ending?: () => string | null;
  /** Records this session's replay on its own. Wired only for a session that keeps one, so a
   *  playback records nothing. */
  readonly recordReplay?: () => Promise<'saved' | 'failed'>;
  /** Whether the viewer of a shared game still holds a seat: closing the window keeps playing with it. */
  readonly holdsSeat?: () => boolean;
  /** The match's statistics, drawn in a large window in place of the ranking list each time it opens. */
  readonly summary?: MatchSummarySource;
  /** A ranked match's part. It stands in place of the statistics until the player asks for them, names
   *  the window by the relay's verdict, and leaves nothing to play on. */
  readonly ranked?: RankedResultSource;
  /** False where the page holds no world to look on at: the window then stands until the player leaves. */
  readonly worldBehind?: boolean;
}

/** What the result window shows of the match's statistics while it is open. */
export interface MatchSummary {
  /** The line under the verdict: the map and the game time. */
  readonly caption: string;
  readonly element: HTMLElement;
  /** Controls placed at the start of the actions row. */
  readonly actions: readonly HTMLElement[];
  /** The ranking list stands under it, as while the match goes on for others the summary holds only the
   *  viewer's own line. */
  readonly withRanking: boolean;
  /** Lay out for a screen of `screen` design px; returns the window's width. */
  fit(screen: PlaneSize): number;
  dispose(): void;
}

export type MatchSummarySource = (open: {
  readonly verdict: MatchOutcome;
  readonly title: string;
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

/** Design px of the window with a ranked match's part, and what it keeps clear of the screen's sides. */
const RANKED_WIDTH = 660;
const RANKED_SIDE_MARGIN = 16;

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
    const won = verdict === 'victory';
    // A spectator watches, a shared game's seat or a recording's viewer alike.
    const watching = deps.sharedClock === true || deps.localPlayer === null;
    const title = ranked
      ? ranked.title()
      : peek
        ? copy.matchPeekTitle
        : won
          ? copy.matchWonTitle
          : verdict === 'defeat'
            ? copy.matchLostTitle
            : copy.matchFinishedTitle;
    const previousFocus = document.activeElement;
    if (actions.pause) deps.pause();
    deps.setCameraSuspended(true);

    const backdrop = document.createElement('div');
    backdrop.className = 'on-system-backdrop on-result-backdrop';
    const plane = createHudPlane(deps.hud.currentScale());
    plane.element.classList.add('on-system-plane');
    backdrop.append(plane.element);
    const frame = createHudWindow(plane.element, {
      title,
      closeLabel: copy.matchContinue,
      width: 480,
      headless: true,
    });
    frame.element.querySelector('.on-window__close')?.remove();
    frame.element.classList.add('on-system-dialog', 'on-result');
    const summary = deps.summary?.({ verdict, title, surface: frame.element }) ?? null;
    if (summary !== null || ranked !== null) frame.element.classList.add('on-result--summary');
    if (ranked !== null) frame.element.classList.add('on-result--ranked');
    frame.element.dataset.result = verdict;
    frame.element.setAttribute('role', 'alertdialog');
    frame.element.setAttribute('aria-modal', 'true');
    const crest = document.createElement('div');
    crest.className = 'on-result__crest';
    crest.setAttribute('aria-hidden', 'true');
    crest.innerHTML = won ? GLYPH.banner : verdict === 'defeat' ? GLYPH.swords : GLYPH.shield;
    const line = (tag: string, className: string, text: string): HTMLElement => {
      const node = document.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    const rule = line('div', 'on-result__rule', '');
    rule.setAttribute('aria-hidden', 'true');
    // A window without the viewer's own verdict tells everyone's.
    const kicker = line(
      'p',
      'on-result__kicker',
      verdict === 'undecided' ? copy.matchTribesKicker : copy.matchKicker,
    );
    const heading = line('h2', 'on-result__title', title);
    // The summary's head stands in one row beside the crest, the ranking list's in a column.
    const inRow = summary !== null || ranked !== null;
    const head = inRow ? line('div', 'on-result__heading', '') : frame.body;
    head.append(kicker, heading);
    if (inRow) {
      if (summary !== null) head.append(line('p', 'on-result__caption', summary.caption));
      const top = line('div', 'on-result__head', '');
      top.append(crest, head);
      frame.body.append(top);
    } else frame.body.prepend(crest);
    if (!inRow) frame.body.append(rule);
    if (terminal && ranked === null)
      head.append(line('p', 'on-result__detail', deps.ending?.() ?? copy.matchFinishedDetail));
    const ranking = deps.ranking?.() ?? [];
    if (ranked !== null) frame.body.append(ranked.element);
    if (summary !== null) frame.body.append(summary.element);
    if (ranked === null && (summary === null || summary.withRanking) && ranking.length > 0) {
      const list = document.createElement('ol');
      list.className = 'on-result__ranking';
      list.setAttribute('aria-label', copy.matchRankingTitle);
      ranking.forEach((rank, index) => {
        const row = document.createElement('li');
        row.className = 'on-result__rank';
        if (rank.player === deps.localPlayer) row.dataset.local = 'true';
        row.dataset.outcome = rank.outcome;
        const name =
          deps.playerNickOf?.(rank.player) ?? deps.seatNameOf?.(rank.player) ?? numberedSeat(rank.player);
        row.append(
          line('span', 'on-result__rank-no', `${index + 1}.`),
          line('span', 'on-result__rank-name', name),
          line(
            'span',
            'on-result__rank-verdict',
            rank.outcome === 'victory' ? copy.matchRankWon : copy.matchRankLost,
          ),
        );
        list.append(row);
      });
      frame.body.append(list);
    }
    if (watching && !peek && ranked === null) head.append(line('p', 'on-result__hint', copy.matchWatchHint));
    const confirm = createSystemConfirm(plane.element);
    const button = (label: string, glyph: string, click: () => void): HTMLButtonElement => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'on-button';
      el.innerHTML = glyph;
      el.append(line('span', '', label));
      el.addEventListener('click', click, { signal: scope.signal });
      return el;
    };
    const dismiss = (): void => {
      deps.onContinue();
      hide();
    };
    const resume = watching
      ? button(copy.matchWatch, GLYPH.eye, dismiss)
      : button(copy.matchContinue, GLYPH.next, dismiss);
    // A shared game runs on behind the window; its seat keeps playing, and only watching gives it up.
    const keepPlaying = ranked === null && watching && deps.holdsSeat?.() === true ? hide : null;
    const primary = keepPlaying === null ? resume : button(copy.matchContinue, GLYPH.next, keepPlaying);
    const [rankedPrimary = primary] = ranked?.actions ?? [];
    rankedPrimary.classList.add('on-result__continue');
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
    const quit = button(copy.returnToMenu, GLYPH.exit, () =>
      leave(
        { title: copy.returnToMenu, message: copy.quitConfirm, confirm: copy.quitConfirmYes },
        deps.onQuit,
      ),
    );
    const row = line('div', 'on-result__actions', '');
    if (ranked !== null) row.append(...ranked.actions);
    if (primary !== resume) row.append(primary);
    const looksOn = deps.worldBehind !== false;
    if (looksOn) row.append(resume);
    const playAgain = peek ? undefined : deps.playAgain;
    if (playAgain !== undefined && verdict === 'defeat') {
      row.append(
        button(copy.playAgain, GLYPH.replay, () =>
          leave(
            { title: copy.playAgain, message: replayQuestion(playAgain), confirm: copy.playAgain },
            playAgain.start,
          ),
        ),
      );
    }
    const onLoad = peek ? undefined : deps.onLoad;
    if (onLoad !== undefined && verdict === 'defeat') {
      row.append(
        button(copy.loadGame, GLYPH.book, () => {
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
    if (!peek) row.append(quit);
    if (summary !== null) row.append(...summary.actions);
    /** Whether the window shows the statistics; a ranked match's own part stands there first. */
    let statistics = ranked === null;
    const statisticsLabel = messages().rankedGame.result;
    const showPart = (): void => {
      if (ranked === null || summary === null) return;
      ranked.element.hidden = statistics;
      summary.element.hidden = !statistics;
      for (const control of summary.actions) control.hidden = !statistics;
      const name = toggle.querySelector('span');
      if (name !== null) name.textContent = statistics ? statisticsLabel.back : statisticsLabel.statistics;
    };
    const toggle = button(statisticsLabel.statistics, GLYPH.scales, () => {
      statistics = !statistics;
      showPart();
      fit();
    });
    if (ranked !== null && summary !== null) resume.before(toggle);
    frame.body.append(row);
    const inert = new Map<HTMLElement, boolean>();
    for (const child of document.body.children) {
      if (child instanceof HTMLElement && !isReportDialog(child)) {
        inert.set(child, child.inert);
        child.inert = true;
      }
    }
    document.body.append(backdrop);
    const fit = (): void => {
      const screen = { width: plane.element.clientWidth, height: plane.element.clientHeight };
      const width = statistics
        ? summary?.fit(screen)
        : Math.min(RANKED_WIDTH, Math.max(0, screen.width - 2 * RANKED_SIDE_MARGIN));
      if (width !== undefined) frame.element.style.width = `${width}px`;
    };
    showPart();
    fit();
    refresh = () => {
      if (ranked === null) return;
      ranked.refresh();
      const name = ranked.title();
      if (heading.textContent !== name) heading.textContent = name;
      frame.element.dataset.result = ranked.outcome();
    };
    refresh();
    const resize = new ResizeObserver(() => {
      void plane.setUiScale(deps.hud.currentScale());
      fit();
    });
    resize.observe(deps.hud.element);
    close = () => {
      close = null;
      refresh = null;
      scope.abort();
      summary?.dispose();
      ranked?.dispose();
      confirm.cancel();
      resize.disconnect();
      backdrop.remove();
      for (const [element, prior] of inert) element.inert = prior;
      deps.setCameraSuspended(false);
      if (actions.pause) deps.resume();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
    document.addEventListener(
      'keydown',
      (event) => {
        // A window opened over the result, such as a player's profile, has the keys.
        if (document.querySelector('dialog[open]') !== null) return;
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          if (confirm.isOpen()) confirm.cancel();
          else if (looksOn) (keepPlaying ?? dismiss)();
        } else if (event.key === 'Tab') {
          const panel =
            plane.element.querySelector('.on-system-confirm [role="alertdialog"]') ?? frame.element;
          const stops = [
            ...panel.querySelectorAll<HTMLElement>(':is(button, input):not(:disabled), [tabindex="0"]'),
          ].filter((stop) => stop.closest('[hidden]') === null);
          const first = stops[0];
          const last = stops.at(-1);
          if (
            event.shiftKey &&
            (document.activeElement === first || !panel.contains(document.activeElement))
          ) {
            event.preventDefault();
            last?.focus();
          } else if (
            !event.shiftKey &&
            (document.activeElement === last || !panel.contains(document.activeElement))
          ) {
            event.preventDefault();
            first?.focus();
          }
        }
      },
      { signal: scope.signal },
    );
    frame.open();
    (rankedPrimary.disabled ? (looksOn ? resume : quit) : rankedPrimary).focus();
  };

  const announce = (outcome: MatchOutcome): void => {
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
      if (state.playersDecided()) show(outcome);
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
      if (suspenders.has(by) === next) return;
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
