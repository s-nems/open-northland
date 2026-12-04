import type { Seat } from '@open-northland/data';
import type { RuleId } from '@open-northland/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setStyleVar, setTip } from '../../../../../hud/dom/parts/dom.js';
import { LEFT_BUTTON } from '../../../../controls/pointer-buttons.js';

/** Editor design values in design px: the pane's width when it first opens, its least width, and the
 *  least width it leaves the flow beside it. The least fits the plan editor's tabs, counts and a
 *  warning dot whole in the widest language (Italian, about 412). */
const PANE_WIDTH = 480;
const PANE_LEAST = 440;
const FLOW_LEAST = 240;

/** How long after a click on a card its second click makes a double click, in ms: the longest wait the
 *  common systems allow. Until then the card stays where it was clicked. */
const DOUBLE_CLICK_MS = 500;
/** The click count a mouse event carries for the second press of a double click. */
const SECOND_CLICK = 2;

/** Session view state, kept while the page lives and never saved. */
const session = { width: PANE_WIDTH };

/** A stage's editor the pane holds, moved in and given back to its place in its stage. */
export interface PaneGuest {
  readonly element: HTMLElement;
  /** Put the element back in its place in its stage. */
  readonly home: () => void;
}

/** The Players stage's plan editor, which the pane holds to edit a seat's plan inside the window. */
export interface PlanGuest extends PaneGuest {
  /** Show `seat`'s plan on the field `path` names, lit; for null on the plan tab it shows. */
  show(seat: Seat, path: readonly (string | number)[] | null): void;
  /** A popover or dialog of the plan is open, whose Esc the shell answers. */
  popover(): boolean;
  /** The seat whose plan the editor shows, null while it shows none. */
  seat(): Seat | null;
  /** Tell `changed` each time the editor's stage drew it anew, which may show another seat or none. */
  listen(changed: () => void): void;
}

export interface FormPaneDeps {
  readonly closeLabel: string;
  /** The author closed the pane by its cross. */
  readonly closed: () => void;
}

/** The pane on the right of the „Przebieg” window that holds the rule form or the plan editor, sized by
 *  its left edge. */
export interface FormPane {
  readonly element: HTMLElement;
  /** The scrolled box the guest stands in, which its popovers keep inside. */
  readonly area: HTMLElement;
  /** The guest held now. */
  holding(): PaneGuest | null;
  /** Hold `guest`, the one held before going home, or none. */
  hold(guest: PaneGuest | null): void;
  /** Scroll the guest to its top, as another rule opened. */
  toTop(): void;
}

export function createFormPane(deps: FormPaneDeps): FormPane {
  const pane = element('aside', 'editor-flow-pane');
  pane.hidden = true;
  setStyleVar(pane, '--editor-flow-pane', `${session.width}px`);
  setStyleVar(pane, '--editor-flow-pane-least', `${PANE_LEAST}px`);
  setStyleVar(pane, '--editor-flow-least', `${FLOW_LEAST}px`);
  const grip = element('div', 'editor-flow-pane__grip');
  grip.setAttribute('aria-hidden', 'true');
  const close = button('editor-flow-pane__close', GLYPH.close);
  setAttribute(close, 'aria-label', deps.closeLabel);
  setTip(close, deps.closeLabel);
  const area = element('div', 'editor-flow-pane__area');
  pane.append(grip, close, area);
  let held: PaneGuest | null = null;

  close.addEventListener('click', () => deps.closed());

  let start: { readonly x: number; readonly width: number } | null = null;
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== LEFT_BUTTON) return;
    start = { x: event.clientX, width: pane.offsetWidth };
    grip.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  grip.addEventListener('pointermove', (event) => {
    const holder = pane.parentElement;
    if (start === null || holder === null) return;
    const scale = pane.getBoundingClientRect().width / pane.offsetWidth || 1;
    const most = Math.max(PANE_LEAST, holder.offsetWidth - FLOW_LEAST);
    session.width = Math.min(most, Math.max(PANE_LEAST, start.width - (event.clientX - start.x) / scale));
    setStyleVar(pane, '--editor-flow-pane', `${session.width}px`);
  });
  grip.addEventListener('lostpointercapture', () => {
    start = null;
  });

  return {
    element: pane,
    area,
    holding: () => held,
    hold(guest) {
      pane.hidden = guest === null;
      if (guest === held) return;
      held?.home();
      held = guest;
      if (guest !== null) area.append(guest.element);
    },
    toTop() {
      area.scrollTop = 0;
    },
  };
}

export interface FormHolderDeps extends FormPaneDeps {
  /** The stage's one rule form. */
  readonly form: PaneGuest;
  readonly plan: () => PlanGuest;
  /** The guest the pane holds changed. */
  readonly changed: () => void;
  /** Whether the window shows. */
  readonly shown: () => boolean;
  /** The rule open in the stage. */
  readonly open: () => RuleId | null;
  /** Scroll rule `id`'s card into view. */
  readonly reveal: (id: RuleId) => void;
  /** Show rule `id`'s neighbourhood, as a double click on its card does. */
  readonly focus: (id: RuleId) => void;
  /** Run `change`, which opens or closes the pane beside the flow, the author's place on it kept. */
  readonly keepPlace: (change: () => void) => void;
}

/** What the pane holds: the rule form from a card opening a rule, or a seat's plan from its plan card,
 *  until the other opens or the pane or the window closes. */
export interface FormHolder {
  readonly pane: FormPane;
  /** Whether the pane holds a guest. */
  held(): boolean;
  /** The seat whose plan the pane holds, else null. */
  plan(): Seat | null;
  /** A card opened a rule, by a click on it for `clicked`. */
  opened(clicked: boolean): void;
  /** Hold `seat`'s plan on the field `path` names, else on the plan tab it shows. */
  openPlan(seat: Seat, path: readonly (string | number)[] | null): void;
  /** Hold the form or give it back, as the window or the open rule changed. */
  place(): void;
  /** The plan editor shows `seat` now, as its stage selected another seat or none: a pane holding the
   *  plan follows it, or closes for null. */
  followPlan(seat: Seat | null): void;
  /** Close the pane until a card opens a rule again. */
  close(): void;
  dispose(): void;
}

export function createFormHolder(deps: FormHolderDeps): FormHolder {
  /** A card opened a rule since the window or the pane last closed. */
  let paneWanted = false;
  let paneShown = false;
  /** The seat a plan card opened, whose plan wins over the form until a rule card opens. */
  let planSeat: Seat | null = null;
  /** When a click on a card opened the pane, while its double click may still come. */
  let clickOpenedAt: number | null = null;
  /** The reveal of the open card a click waits with until its double click can no longer come. */
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  const revealOpen = (): void => {
    const open = deps.open();
    if (open !== null) deps.reveal(open);
  };
  /** The seat whose plan the pane held at the last report, null while it held none. */
  let reportedSeat: Seat | null = null;
  /** The pane holds the form while it is wanted and a rule is open; as it opens, the open card is
   *  scrolled into the room left of it. A change of the guest or of the plan's seat is reported: the
   *  plan editor is one guest for every seat. */
  const placeForm = (): void => {
    const shown = deps.shown();
    const hold = planSeat === null && paneWanted && shown && deps.open() !== null;
    const opening = hold && !paneShown;
    paneShown = hold;
    const guest = hold ? deps.form : planSeat !== null && shown ? deps.plan() : null;
    const seat = guest === null ? null : planSeat;
    if (guest === pane.holding() && seat === reportedSeat) return;
    if (guest !== pane.holding()) deps.keepPlace(() => pane.hold(guest));
    reportedSeat = seat;
    deps.changed();
    if (opening && revealTimer === undefined) revealOpen();
  };
  const closePane = (): void => {
    clearTimeout(revealTimer);
    revealTimer = undefined;
    clickOpenedAt = null;
    paneWanted = false;
    planSeat = null;
    placeForm();
  };
  const pane = createFormPane({
    ...deps,
    closed() {
      closePane();
      deps.closed();
    },
  });
  /** The press under way is the second of the card's double click whose first click opened the pane. */
  let secondPress = false;
  // The second press of a card's double click that lands on the pane its first click opened is the
  // card's: the pane closes again and the neighbourhood shows. Every other press is the pane's. A press
  // is judged as it starts: its pointerdown, which counts no clicks, by the wait alone, then its
  // mousedown by the browser's click count too; its click and dblclick follow that judgement.
  const doubleOnPane = (event: MouseEvent): void => {
    const pointer = event.type === 'pointerdown';
    if (pointer || event.type === 'mousedown') {
      const inWait = clickOpenedAt !== null && performance.now() - clickOpenedAt <= DOUBLE_CLICK_MS;
      secondPress = inWait && (pointer || event.detail >= SECOND_CLICK);
      // A press the browser counts afresh, or one past the wait, ends the card's double click.
      if (!secondPress) clickOpenedAt = null;
    }
    if (!secondPress || (!pointer && event.detail < SECOND_CLICK)) return;
    event.stopPropagation();
    // A cancelled pointerdown would take away the mousedown that counts the clicks.
    if (pointer) return;
    event.preventDefault();
    const open = deps.open();
    if (event.type !== 'mousedown' || open === null) return;
    closePane();
    deps.focus(open);
  };
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick'] as const)
    pane.element.addEventListener(type, doubleOnPane, { capture: true });

  return {
    pane,
    held: () => pane.holding() !== null,
    plan: () => (pane.holding() === null ? null : planSeat),
    opened(clicked) {
      clearTimeout(revealTimer);
      revealTimer = undefined;
      planSeat = null;
      // A click leaves its card under the pointer until its double click can no longer come.
      if (clicked) {
        clickOpenedAt = paneShown ? null : performance.now();
        revealTimer = setTimeout(() => {
          revealTimer = undefined;
          if (paneShown) revealOpen();
        }, DOUBLE_CLICK_MS);
      }
      paneWanted = true;
      placeForm();
      if (!clicked) revealOpen();
    },
    openPlan(seat, path) {
      clearTimeout(revealTimer);
      revealTimer = undefined;
      clickOpenedAt = null;
      planSeat = seat;
      placeForm();
      deps.plan().show(seat, path);
    },
    place: placeForm,
    followPlan(seat) {
      if (planSeat === null || seat === planSeat) return;
      if (seat === null) {
        closePane();
        return;
      }
      planSeat = seat;
      placeForm();
    },
    close: closePane,
    dispose() {
      clearTimeout(revealTimer);
      pane.hold(null);
    },
  };
}
