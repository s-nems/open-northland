import { formatMessage, messages } from '@open-northland/i18n';
import type { HudModel } from '@open-northland/render';
import { GLYPH, menuArt } from '@open-northland/ui/icons';
import { setAttribute, setClass, setHidden, setTip, setTitle } from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { formatPeaceLeft, formatSimClock } from '../../summary/model.js';
import type { SeatArmy, SeatStanding } from '../../summary/standings.js';
import {
  DEV_GAME_SPEED_STATES,
  GAME_SPEED_STATES,
  type GameSpeedControl,
  type RunningGameSpeed,
  UNLIMITED_GAME_SPEED,
} from '../../tool-panel/game-speed.js';
import { createReplayProgress } from '../replay-bar.js';
import { createObserverPicker, type ObserverPickerDeps } from './observer-picker.js';
import { createObserverStandings } from './standings.js';
import { createHudSummary, type HudSummaryDeps } from './summary.js';

const MENU_MEDALLION_PX = 34;
const MENU_ART_PX = 29;

/** How the speed segments read beside the player's control. `slowed` dims the pressed segment while
 *  the game runs below its request (a paced room, a local loop falling short), pressing `pressed`
 *  instead of the control's speed when set. `held` presses the pause and disables the bar while a
 *  relayed room waits for a member. The title says why. */
export type SpeedBarLook =
  | { readonly kind: 'slowed'; readonly title: string; readonly pressed: RunningGameSpeed | null }
  | { readonly kind: 'held'; readonly title: string };

function sameSpeedBarLook(a: SpeedBarLook | null, b: SpeedBarLook | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind || a.title !== b.title) return false;
  return a.kind === 'held' || (b.kind === 'slowed' && a.pressed === b.pressed);
}

/** A spectator's part of the bar: the seat picker, and every seat's standing while it watches none. */
export interface ObserverBarDeps extends ObserverPickerDeps {
  /** Each watched seat's standing over the snapshot shown; read only while no single seat is watched. */
  readonly standings: () => readonly SeatStanding[];
  /** A seat's army over the snapshot shown; read only while its standing's breakdown is open. */
  readonly army: (player: number) => SeatArmy;
  /** Opens the match's summary as it stands, for a local spectator; absent, the bar offers none. */
  readonly matchSummary?: (() => void) | undefined;
}

export interface HudSystemBarDeps {
  /** Set for a spectator: the seat picker leads the bar, before the seat's counters, which give way to
   *  every seat's standing while it watches no single seat. */
  readonly observer?: ObserverBarDeps | undefined;
  readonly summary: HudSummaryDeps;
  readonly onPauseToggle: () => void;
  readonly onSpeed: (running: RunningGameSpeed) => void;
  /** The one speed the session ever runs at: it stands alone beside the pause and takes no press. */
  readonly fixedSpeed?: { readonly running: RunningGameSpeed; readonly title: string } | undefined;
  /** Adds the ×5..×60 and unlimited segments after ×3. */
  readonly devSpeeds?: boolean;
  /** The watch's progress cell: the playback's tick against the recording's last, shown where the
   *  session clock stands - the watch's time is the playback's. */
  readonly replay?: { readonly untilTick: number; readonly title?: string | undefined };
  readonly onMenu: () => void;
  /** The caller's own node standing first in the bar's row (the frame rate, the debug tools). Hidden
   *  while empty. */
  readonly lead?: HTMLElement;
}

/** The top-right bar, one panel: the summary counters (for a spectator watching no single seat, the
 *  standings strip), the lobby peace's countdown while it holds, the sim clock, the pause and
 *  running-speed segments and the game-menu medallion. */
export interface HudSystemBar {
  /** Show the control as it stands; never pushes to the loop. */
  setSpeed(control: GameSpeedControl): void;
  /** Null restores the plain look. While `held`, a click on the bar does nothing. */
  setLook(look: SpeedBarLook | null): void;
  /** What the pause button says of itself, beside its name; null for nothing. */
  setPauseNote(note: string | null): void;
  /** Show the tick's figures and clock, and the countdown to `peaceHoldsUntil` (null hides it); the same
   *  model twice costs nothing. */
  update(model: HudModel, peaceHoldsUntil: number | null): void;
  /** Hang `node` just left of the bar, right-aligned to it on its vertical centre; null takes the hung
   *  node down. The bar owns the place, the caller the node. */
  setAside(node: HTMLElement | null): void;
  /** Whether an open list of the bar (the seat picker, a breakdown under the keyboard) takes this Escape
   *  itself, ahead of whatever lies under it. */
  takesEscape(event: KeyboardEvent): boolean;
  dispose(): void;
}

const isRunning = (state: string): state is RunningGameSpeed => state !== 'paused';

export function createHudSystemBar(plane: HTMLElement, deps: HudSystemBarDeps): HudSystemBar {
  const copy = messages().hud.shell;
  const bar = document.createElement('div');
  bar.className = 'on-bar on-bar--right on-panel';
  Object.assign(bar.style, { position: 'absolute', top: '0', right: '0' });

  const observer = deps.observer;
  const picker = observer === undefined ? null : createObserverPicker(observer);
  const standings =
    observer === undefined
      ? null
      : createObserverStandings({
          seats: observer.seats,
          nickOf: observer.nickOf,
          playerColourOf: observer.playerColourOf,
          onWatch: observer.onWatch,
          army: observer.army,
          paintGood: deps.summary.paintGood,
          goodLabel: deps.summary.goodLabel,
        });
  const summary = createHudSummary(deps.summary);
  const matchSummary = observer?.matchSummary;
  const summaryButton = matchSummary === undefined ? null : document.createElement('button');
  if (summaryButton !== null && matchSummary !== undefined) {
    summaryButton.type = 'button';
    summaryButton.className = 'on-bar__count on-picker__button on-bar__summary';
    summaryButton.innerHTML = GLYPH.crown;
    summaryButton.setAttribute('aria-label', copy.matchSummary);
    setTip(summaryButton, copy.matchSummary);
    summaryButton.addEventListener('click', matchSummary);
  }
  const progress = deps.replay === undefined ? null : createReplayProgress(deps.replay.untilTick);
  if (progress !== null && deps.replay?.title !== undefined) setTitle(progress.root, deps.replay.title);

  // The peace's own framed cell: a glyph and the time left, its name and meaning in the label and tip.
  const peace = document.createElement('span');
  peace.className = 'on-peace';
  peace.setAttribute('role', 'timer');
  peace.hidden = true;
  peace.innerHTML = GLYPH.peace;
  const peaceTime = document.createElement('b');
  peace.append(peaceTime);
  const peaceChip = createTooltip();
  const peaceTips = attachTipLayer(peace, peaceChip);
  let shownPeace = '';

  const clock = document.createElement('time');
  clock.className = 'on-clock';
  clock.setAttribute('role', 'timer');
  const clockCopy = messages().hud.summary;
  setTip(peace, clockCopy.peaceTitle);
  let shownClock = '';

  const speed = document.createElement('div');
  speed.className = 'on-speed';
  speed.setAttribute('role', 'toolbar');
  speed.setAttribute('aria-label', copy.speedLabel);
  let control: GameSpeedControl | null = null;
  let look: SpeedBarLook | null = null;
  const segment = (label: string, onClick: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      if (look?.kind !== 'held') onClick();
    });
    speed.append(button);
    return button;
  };
  const pause = segment(copy.pause, deps.onPauseToggle);
  pause.textContent = '❚❚';
  const running = new Map<RunningGameSpeed, HTMLButtonElement>();
  for (const spec of [...GAME_SPEED_STATES, ...(deps.devSpeeds === true ? DEV_GAME_SPEED_STATES : [])]) {
    if (!isRunning(spec.state)) continue;
    const state = spec.state;
    const { fixedSpeed } = deps;
    if (fixedSpeed !== undefined && fixedSpeed.running !== state) continue;
    const unlimited = spec.tickMultiplier === UNLIMITED_GAME_SPEED;
    const label = unlimited ? copy.speedUnlimited : formatMessage(copy.speed, { factor: spec.factor });
    const button = segment(label, () => deps.onSpeed(state));
    if (unlimited) {
      button.innerHTML = GLYPH.infinity;
      setTitle(button, label);
    } else button.textContent = `×${spec.factor}`;
    if (fixedSpeed !== undefined) {
      button.disabled = true;
      setTitle(button, fixedSpeed.title);
    }
    running.set(state, button);
  }

  const menu = document.createElement('button');
  menu.type = 'button';
  menu.className = 'on-medallion';
  menu.setAttribute('aria-label', copy.menu);
  Object.assign(menu.style, {
    width: `${MENU_MEDALLION_PX}px`,
    height: `${MENU_MEDALLION_PX}px`,
    marginLeft: '3px',
  });
  menu.innerHTML = menuArt(MENU_ART_PX);
  menu.addEventListener('click', deps.onMenu);

  // Out of the bar's flex row: it stands on the bar's left edge, whatever the counters' width.
  const aside = document.createElement('div');
  aside.className = 'on-bar__aside';

  if (deps.lead !== undefined) {
    deps.lead.classList.add('on-bar__lead');
    bar.append(deps.lead);
  }
  if (picker !== null) bar.append(picker.element);
  if (summaryButton !== null) bar.append(summaryButton);
  if (standings !== null) bar.append(standings.element);
  bar.append(
    summary.element,
    peace,
    // A watch's time and its progress are one cell: the recording's fill takes the session clock's
    // slot, for the playback's tick is the time the bar tells.
    ...(progress === null ? [clock] : [progress.root]),
    speed,
    menu,
    aside,
  );
  plane.append(bar);
  const showSpeed = (): void => {
    if (control === null) return;
    const held = look?.kind === 'held';
    const paused = held || control.paused;
    const pressed = look?.kind === 'slowed' && look.pressed !== null ? look.pressed : control.running;
    setAttribute(pause, 'aria-pressed', String(paused));
    for (const [state, button] of running) {
      setAttribute(button, 'aria-pressed', String(!paused && pressed === state));
    }
    setClass(speed, 'on-speed--slowed', look?.kind === 'slowed');
    setClass(speed, 'on-speed--held', held);
    if (held) setAttribute(speed, 'aria-disabled', 'true');
    else speed.removeAttribute('aria-disabled');
    setTitle(speed, look?.title ?? '');
  };

  return {
    takesEscape: (event) =>
      picker?.isOpen() === true || standings?.takesEscape(event) === true || summary.takesEscape(event),
    setSpeed: (next) => {
      control = next;
      showSpeed();
    },
    setLook: (next) => {
      if (sameSpeedBarLook(look, next)) return;
      look = next;
      showSpeed();
    },
    setPauseNote: (note) => {
      setTitle(pause, note ?? '');
      setAttribute(pause, 'aria-label', note === null ? copy.pause : `${copy.pause}. ${note}`);
    },
    update: (model, peaceHoldsUntil) => {
      picker?.refresh();
      // Watching no single seat, the bar shows every seat's standing in place of nobody's counters.
      const overview = observer !== undefined && observer.viewer.seat() === null;
      standings?.setShown(overview);
      setHidden(summary.element, overview);
      if (overview) standings?.update(observer.standings());
      else summary.update(model);
      const left = peaceHoldsUntil === null ? '' : formatPeaceLeft(peaceHoldsUntil, model.tick);
      if (left !== shownPeace) {
        shownPeace = left;
        peace.hidden = left === '';
        peaceTime.textContent = left;
        peace.setAttribute('aria-label', formatMessage(clockCopy.peace, { time: left }));
      }
      // One time cell: without a recording the session clock tells the time; a watch's playback
      // time is its progress cell's, so the clock stays out of the row while the fill stands.
      if (progress === null) {
        const text = formatSimClock(model.tick);
        if (text !== shownClock) {
          shownClock = text;
          clock.textContent = text;
          clock.setAttribute(
            'aria-label',
            formatMessage(clockCopy.count, { name: clockCopy.clock, count: text }),
          );
        }
      } else progress.update(model.tick);
    },
    setAside: (node) => {
      if (node === null) aside.replaceChildren();
      else if (aside.firstElementChild !== node) aside.replaceChildren(node);
    },
    dispose: () => {
      picker?.dispose();
      standings?.dispose();
      summary.dispose();
      peaceTips.dispose();
      peaceChip.destroy();
      bar.remove();
    },
  };
}
