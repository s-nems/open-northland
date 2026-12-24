import { isReportDialog } from '@open-northland/client-shell/diag/report/dialog';
import { formatMessage, messages } from '@open-northland/i18n';
import { createHudPlane, type HudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';
import { KICK_COUNTDOWN_MS, type NetLinkLoss } from '../../network/model.js';
import { cancelOpenChoices } from '../choice-window.js';

const MS_PER_SECOND = 1000;

export interface LinkLostScreenDeps {
  readonly hud: Pick<HudPlane, 'element' | 'currentScale'>;
  readonly setCameraSuspended: (suspended: boolean) => void;
  /** The one thing the screen lets the player do: leave the game. */
  readonly onLeave: () => void;
  /** What the others may do once they waited long enough; absent, they vote this client out. */
  readonly wait?: (() => LinkLostWait) | undefined;
  /** Wall milliseconds on the clock the loss's `waitedSinceMs` is on; default `performance.now`. */
  readonly now?: () => number;
}

/** How long the room waits for this client, and what follows. */
export type LinkLostWait =
  | {
      readonly waitMs: number;
      /** Said while the wait runs, and once it is over. */
      readonly running: string;
      readonly over: string;
    }
  /** No time runs against this client. */
  | { readonly waitMs: null; readonly running: string };

export interface LinkLostScreen {
  /** Once a frame: up over everything while the link is lost, counting down the room's wait; gone
   *  once the relay is heard again. */
  refresh(loss: NetLinkLoss | null): void;
  /** True while the screen owns the page: no click reaches the game and no key is the shell's. */
  isOpen(): boolean;
  dispose(): void;
}

/** Whole seconds left of the room's wait, 0 once it is over. */
function secondsLeft(loss: Extract<NetLinkLoss, { kind: 'dropped' }>, waitMs: number, nowMs: number): number {
  return Math.ceil(Math.max(0, waitMs - (nowMs - loss.waitedSinceMs)) / MS_PER_SECOND);
}

/** What a relayed game shows the player whose own link is lost: the pause wash, one window saying so
 *  with the same countdown the other players see beside this client's name, and a way out. Everything
 *  under it is inert, so no order is clicked or keyed into a game that cannot carry it. */
export function createLinkLostScreen(deps: LinkLostScreenDeps): LinkLostScreen {
  const scope = new AbortController();
  const now = deps.now ?? ((): number => performance.now());
  const copy = messages().hud.linkLost;
  const backdrop = document.createElement('div');
  backdrop.className = 'on-system-backdrop';
  backdrop.hidden = true;
  const scale = deps.hud.currentScale;
  const plane = createHudPlane(scale());
  plane.element.classList.add('on-system-plane');
  backdrop.append(plane.element);
  const frame = createHudWindow(plane.element, {
    title: copy.title,
    closeLabel: copy.leave,
    width: 360,
    compact: true,
  });
  frame.element.querySelector('.on-window__close')?.remove();
  frame.element.classList.add('on-system-dialog', 'on-link-lost');
  frame.element.setAttribute('role', 'alertdialog');
  frame.element.setAttribute('aria-modal', 'true');
  const message = document.createElement('p');
  message.className = 'on-link-lost__message';
  const countdown = document.createElement('p');
  countdown.className = 'on-link-lost__countdown';
  // The ticking number stays silent to a screen reader; the hint says once when the vote opens.
  const hint = document.createElement('p');
  hint.className = 'on-link-lost__hint';
  hint.setAttribute('aria-live', 'polite');
  const actions = document.createElement('div');
  actions.className = 'on-link-lost__actions';
  const leave = document.createElement('button');
  leave.type = 'button';
  leave.className = 'on-button';
  leave.textContent = copy.leave;
  leave.addEventListener('click', () => {
    if (!scope.signal.aborted) deps.onLeave();
  });
  actions.append(leave);
  frame.body.append(message, countdown, hint, actions);
  document.body.append(backdrop);

  const inert = new Map<HTMLElement, boolean>();
  let previousFocus: Element | null = null;
  let shown: { readonly kind: NetLinkLoss['kind']; readonly seconds: number; readonly text: string } | null =
    null;

  // A click beside the window lands nowhere; the button keeps the focus so Enter still leaves.
  backdrop.addEventListener('click', () => leave.focus(), { signal: scope.signal });
  // No key under the screen is the game's: the shell's hotkeys, the orders and the camera all listen
  // on the document or the window below this listener.
  document.addEventListener(
    'keydown',
    (event) => {
      if (backdrop.hidden) return;
      event.stopPropagation();
      if (event.key === 'Tab') {
        event.preventDefault();
        leave.focus();
      }
    },
    { signal: scope.signal },
  );
  const resize = new ResizeObserver(() => void plane.setUiScale(scale()));
  resize.observe(deps.hud.element);

  const show = (): void => {
    if (!backdrop.hidden) return;
    cancelOpenChoices();
    previousFocus = document.activeElement;
    for (const child of document.body.children) {
      if (child instanceof HTMLElement && child !== backdrop && !isReportDialog(child)) {
        inert.set(child, child.inert);
        child.inert = true;
      }
    }
    deps.setCameraSuspended(true);
    void plane.setUiScale(scale());
    backdrop.hidden = false;
    frame.open();
    leave.focus();
  };
  const hide = (): void => {
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    frame.close();
    shown = null;
    deps.setCameraSuspended(false);
    for (const [element, prior] of inert) element.inert = prior;
    inert.clear();
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  };
  const vote = { waitMs: KICK_COUNTDOWN_MS, running: copy.voteOpensIn, over: copy.voteOpen };
  const write = (loss: NetLinkLoss): void => {
    const wait = deps.wait?.() ?? vote;
    const seconds =
      loss.kind === 'dropped' && wait.waitMs !== null ? secondsLeft(loss, wait.waitMs, now()) : 0;
    const text = loss.kind === 'closed' ? loss.reason : '';
    if (shown !== null && shown.kind === loss.kind && shown.seconds === seconds && shown.text === text)
      return;
    shown = { kind: loss.kind, seconds, text };
    if (loss.kind === 'closed') {
      message.textContent = formatMessage(copy.closed, { reason: loss.reason });
      countdown.hidden = true;
      hint.textContent = copy.closedHint;
      return;
    }
    message.textContent = copy.dropped;
    countdown.hidden = wait.waitMs === null;
    countdown.textContent = formatMessage(copy.seconds, { seconds });
    hint.textContent = wait.waitMs === null || seconds > 0 ? wait.running : wait.over;
  };

  return {
    refresh(loss): void {
      if (loss === null) {
        hide();
        return;
      }
      show();
      write(loss);
    },
    isOpen: () => !backdrop.hidden,
    dispose(): void {
      hide();
      scope.abort();
      resize.disconnect();
      backdrop.remove();
    },
  };
}
