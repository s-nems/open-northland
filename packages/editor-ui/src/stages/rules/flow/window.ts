import type { Seat } from '@open-northland/data';
import type { PlanCard, RuleFlow } from '@open-northland/editor/rules';
import { messages } from '@open-northland/i18n';
import type { RuleId } from '@open-northland/map-format';
import { createFloatingWindow, type FloatingWindow } from '@open-northland/ui/floating-window';
import { isTypingTarget } from '@open-northland/ui/hotkeys';
import { element, setAttribute } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { lineGlyph } from '../../../shell/glyphs.js';
import { keyboardBackTo } from '../../../shell/navigation/links.js';
import { zoomKeyOf } from '../../../view/camera.js';
import { createFormHolder, type FormHolder, type PaneGuest, type PlanGuest } from './editing/form-pane.js';
import { flowEscape } from './escape.js';
import { createFlowHead, flipToggle } from './head.js';
import type { FlowLevel } from './layout.js';
import { createFlowLegend, type FlowLegend } from './legend.js';
import { NATURAL_SCALE, steppedScale } from './scale.js';
import type { RuleFlowView } from './view.js';
import { createPlaceToggles, firstPlaces, maximisedBox, type WindowPlaces } from './window-place.js';
import './flow.css';

/** Editor design value of the window, in design px: its least size, whose width holds the head's
 *  controls on one line with a rule focused and a search counted. */
const LEAST = { width: 520, height: 300 } as const;

/* An arrow struck through. */
const OFF_GLYPH = lineGlyph('<path d="M3 12h15M14 8l4 4-4 4M6 5l12 14"/>');

/** Session view state, kept while the page lives across the editor's rebuilds and never saved. */
const session: { places: WindowPlaces; open: boolean; offShown: boolean; scale: number; level: FlowLevel } = {
  places: firstPlaces(),
  open: false,
  offShown: false,
  scale: NATURAL_SCALE,
  level: 'compact',
};

/** What the window shows, which the map's layers follow: closed, open, or open with `seat`'s plan in its
 *  pane. */
export type FlowPresence =
  | { readonly kind: 'closed' | 'open' }
  | { readonly kind: 'plan'; readonly seat: Seat };

export interface FlowWindowDeps {
  readonly words: EditorMessages['rules']['flow'];
  /** The rule list's words, whose tags the key explains. */
  readonly listWords: EditorMessages['rules']['list'];
  readonly tag: string;
  /** The editor's frame, which the window stands over. */
  readonly frame: () => HTMLElement;
  /** The part of the frame where the map shows, which „pokaż mapę” leaves free. */
  readonly mapView: () => HTMLElement;
  /** „Przebieg”, which opens and closes the window and takes the keyboard back. */
  readonly button: HTMLButtonElement;
  readonly view: RuleFlowView;
  /** The flow and the plan cards to show and the documents their cards read. */
  readonly read: () => {
    readonly flow: RuleFlow;
    readonly plans: readonly PlanCard[];
    readonly reads: readonly unknown[];
  };
  /** The rule open in the stage. */
  readonly open: () => RuleId | null;
  /** The rules the list's search language finds for `search`. */
  readonly matches: (search: string) => ReadonlySet<RuleId>;
  /** The rules among them whose name or number holds `search`. */
  readonly named: (search: string) => ReadonlySet<RuleId>;
  /** The rules the list shows while its search or a filter narrows it, else null. */
  readonly listShown: () => ReadonlySet<RuleId> | null;
  readonly title: (id: RuleId) => string;
  /** The rules that name place `id` and its name; null for a place the script lacks. */
  readonly place: (id: string) => { readonly rules: ReadonlySet<RuleId>; readonly name: string } | null;
  /** The stage's rule form, which the window's pane holds once a card opened a rule, and whether a
   *  popover or dialog of the stage is open, whose Esc the shell answers. */
  readonly form: { readonly guest: PaneGuest; readonly popover: () => boolean };
  /** The plan editor the pane holds once a plan card opened a plan. */
  readonly plan: () => PlanGuest;
  readonly presence: (shown: FlowPresence) => void;
  /** Hand the keyboard to the open stage's panel, as the control that opened the window hides. */
  readonly keyboardBack: () => void;
  /** The stage's own keys, such as Ctrl + D, which the window outside the stage hands on but Esc. */
  readonly stageKey: (event: KeyboardEvent) => void;
}

/** The „Przebieg” window: the flow view in a window the author moves, sizes and closes. */
export interface FlowWindow {
  /** Follow the script, the list and the open rule, while the window shows. */
  update(): void;
  /** Dim every card that does not name place `id`, chosen on the map; false while the window is closed. */
  filterPlace(id: string): boolean;
  /** The box the rule form's popovers keep inside while the pane holds it, else null. */
  formArea(): HTMLElement | null;
  /** Run `step`, an undo or redo, the keyboard kept in the flow where it was there. */
  keepKeyboard(step: () => void): void;
  /** Open with `seat`'s plan in the pane, its card marked where one shows; Esc's last press gives the
   *  keyboard to `opener`. */
  openPlan(seat: Seat, opener: HTMLElement): void;
  /** Another stage opened and hid the window: what its pointer lit on the map goes. */
  left(): void;
  /** Whether the window is open maximised, over the whole map. */
  coversMap(): boolean;
  dispose(): void;
}

export function createFlowWindow(deps: FlowWindowDeps): FlowWindow {
  const { words, view } = deps;
  let window: FloatingWindow | null = null;
  let head: ReturnType<typeof createFlowHead> | null = null;
  let markedOpen: RuleId | null = null;
  let holder: FormHolder | null = null;
  let legend: FlowLegend | null = null;
  /** The control that opened the window, which takes the keyboard back as it closes. */
  let opener: HTMLElement = deps.button;
  /** The plan the pane held at the last report. */
  let reported: Seat | null = null;
  /** The map's layers and the band follow what the window shows; a plan the pane takes comes into view
   *  left of it, as an opened rule's card does. */
  const report = (): void => {
    const plan = window?.isOpen() === true ? (holder?.plan() ?? null) : null;
    deps.presence(
      window?.isOpen() !== true
        ? { kind: 'closed' }
        : plan === null
          ? { kind: 'open' }
          : { kind: 'plan', seat: plan },
    );
    view.plans.markOpen(plan, plan !== reported);
    reported = plan;
  };
  /** One rule's neighbourhood shows. */
  let focusedOn: RuleId | null = null;

  function made(): FloatingWindow {
    if (window !== null) return window;
    const off = flipToggle(OFF_GLYPH, words.offToggle, words.offToggleTip, session.offShown, (on) => {
      session.offShown = on;
      view.showOff(on);
    });
    view.showOff(session.offShown);
    view.setLevel(session.level);
    view.zoom(session.scale);
    const placing = createPlaceToggles({
      words,
      frame: deps.frame,
      mapView: deps.mapView,
      places: session.places,
      window: () => ({ moveTo: (box) => view.keepPlace(() => made.moveTo(box)) }),
      moved: () => holder?.place(),
    });
    const formHolder = createFormHolder({
      form: deps.form.guest,
      plan: deps.plan,
      changed: report,
      closeLabel: messages().hud.shell.close,
      closed: () => made.element.focus(),
      shown: () => window?.isOpen() === true,
      open: deps.open,
      reveal: (id) => view.reveal(id),
      focus: (id) => view.focus(id),
      keepPlace: (change) => view.keepPlace(change),
    });
    // The plan editor's stage may select another seat or none behind the pane: the pane follows the
    // seat it shows, with or without a plan card, and closes once it shows none.
    deps.plan().listen(() => {
      if (formHolder.plan() === null) return;
      const keyboardInPane = formHolder.pane.element.contains(document.activeElement);
      formHolder.followPlan(deps.plan().seat());
      if (keyboardInPane && !formHolder.pane.element.contains(document.activeElement)) made.element.focus();
    });
    const made = createFloatingWindow({
      title: words.title,
      frame: deps.frame(),
      box: session.places.at === 'maximised' ? null : session.places.at,
      place: () => maximisedBox(deps.frame(), deps.mapView()),
      least: LEAST,
      className: 'editor-flow-window',
      moved: (box) => placing.placed(box),
      closed: () => closedDown(true),
      escape: (event) => answerEscape(event, made),
    });
    made.element.tabIndex = -1;
    made.element.addEventListener('keydown', (event) => {
      // The zoom keys zoom the flow here, never the map behind the window.
      const zoomKey = zoomKeyOf(event);
      if (zoomKey !== null) {
        event.preventDefault();
        event.stopPropagation();
        view.zoom(zoomKey === 'actualSize' ? NATURAL_SCALE : steppedScale(session.scale, zoomKey));
        return;
      }
      // The plan editor's keys are its own, never the rule list's.
      const inPane = event.target instanceof Node && formHolder.pane.element.contains(event.target);
      if (event.key !== 'Escape' && !(inPane && holder?.plan() !== null)) deps.stageKey(event);
    });
    const tools = createFlowHead({
      words,
      tag: deps.tag,
      view,
      matches: deps.matches,
      named: deps.named,
      listShown: deps.listShown,
      place: deps.place,
      title: deps.title,
      scale: session.scale,
      level: session.level,
      leave: () => made.element.focus(),
    });
    view.listen({
      zoomed(scale) {
        session.scale = scale;
        tools.zoomed(scale);
      },
      levelShown(level) {
        session.level = level;
        tools.levelShown(level);
      },
      focused(neighbourhood) {
        focusedOn = neighbourhood?.rule ?? null;
        tools.focused(neighbourhood);
      },
      opened: (_id, clicked) => formHolder.opened(clicked),
      planOpened: (seat, path) => formHolder.openPlan(seat, path),
      // A double click shows the neighbourhood alone, the pane out of its way.
      doubled: () => formHolder.close(),
      offShown() {
        session.offShown = true;
        off.set(true);
      },
    });
    legend = createFlowLegend(deps.frame(), words, deps.listWords, deps.tag);
    made.tools.append(tools.element, off.button, placing.dock, legend.button, placing.maximise);
    const split = element('div', 'editor-flow-split');
    split.append(view.element, formHolder.pane.element);
    made.body.append(split);
    holder = formHolder;
    head = tools;
    window = made;
    return made;
  }
  const shown = (open: boolean): void => setAttribute(deps.button, 'aria-pressed', String(open));
  /** What the window's closing undoes, however it closed; the pane's guests go home before the
   *  keyboard goes back to the opener, which may stand in one of them. */
  const closedDown = (keyboardBack: boolean): void => {
    session.open = false;
    view.unlight();
    shown(false);
    holder?.close();
    report();
    if (!keyboardBack) return;
    keyboardBackTo(opener)();
    if (document.activeElement !== opener) deps.keyboardBack();
  };
  /** Esc in the window, one layer per press; false leaves the window to close. */
  function answerEscape(event: KeyboardEvent, made: FloatingWindow): boolean {
    // An input method's Esc drops its candidates, and the field keeps the keyboard.
    if (event.isComposing) return true;
    const step = flowEscape({
      popover: deps.form.popover() || (holder?.plan() !== null && deps.plan().popover()),
      typing: isTypingTarget(event.target),
      focus: focusedOn !== null,
      pane: holder?.held() === true,
      link: view.linkSelected(),
    });
    if (step === 'window') return false;
    // The shell closes a popover of the stage on this press.
    if (step === 'popover') return true;
    event.preventDefault();
    if (step === 'field') made.element.focus();
    else if (step === 'focus') view.focus(null);
    else if (step === 'link') view.dropLink();
    else {
      const keyboardInPane = holder?.pane.element.contains(document.activeElement) === true;
      holder?.close();
      if (keyboardInPane) made.element.focus();
    }
    return true;
  }

  function update(): void {
    if (window?.isOpen() !== true) return;
    const { flow, plans, reads } = deps.read();
    view.show(flow, plans, reads);
    head?.update();
    const open = deps.open();
    view.markOpen(open, open !== markedOpen);
    if (open !== markedOpen) holder?.pane.toTop();
    markedOpen = open;
    holder?.place();
  }
  function show(): void {
    const opened = made();
    opened.open();
    session.open = true;
    shown(true);
    markedOpen = null;
    view.rest();
    update();
    report();
  }

  deps.button.addEventListener('click', () => {
    if (window?.isOpen() === true) {
      window.close();
      closedDown(false);
      return;
    }
    opener = deps.button;
    show();
    window?.element.focus();
  });
  // Back after a rebuild of the editor, the window opens where the author left it once the frame is laid out.
  const reopening = session.open ? requestAnimationFrame(show) : 0;

  return {
    update,
    filterPlace: (id) => window?.isOpen() === true && head?.filterPlace(id) === true,
    formArea: () => (holder?.pane.holding() === deps.form.guest ? holder.pane.area : null),
    keepKeyboard(step) {
      const held = document.activeElement;
      const inFlow = held instanceof HTMLElement && view.element.contains(held);
      step();
      // The rule the step changed opens: its card comes into view, lit a moment.
      const open = deps.open();
      if (window?.isOpen() === true && open !== null) view.spotlight([open]);
      if (!inFlow || view.element.contains(document.activeElement)) return;
      (held.isConnected ? held : (window?.element ?? held)).focus({ preventScroll: true });
    },
    openPlan(seat, from) {
      opener = from;
      if (window?.isOpen() !== true) show();
      holder?.openPlan(seat, null);
      // The opener moved into the pane with the plan editor, where it hides.
      window?.element.focus();
    },
    left: () => view.unlight(),
    coversMap: () => window?.isOpen() === true && session.places.at === 'maximised',
    dispose() {
      cancelAnimationFrame(reopening);
      holder?.dispose();
      view.dispose();
      legend?.dispose();
      window?.dispose();
    },
  };
}
