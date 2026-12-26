import type { MatchOutcome } from '@open-northland/sim';
import type { PlaneSize } from '@open-northland/ui/layout/plane-size';
import { element, setAttribute, setHidden, write } from '@open-northland/ui/parts/dom';
import { createHudPlane, type HudPlane } from '@open-northland/ui/root';
import { createHudWindow } from '@open-northland/ui/window';

/** Design px the window keeps clear of the screen's edges, as `.on-system-dialog` caps its height, its widest,
 *  and its width without statistics. */
const SCREEN_MARGIN = 16;
const MAX_WIDTH = 1180;
const PLAIN_WIDTH = 480;
/** Design px of a screen too low for the window's usual spacing, as one of 720 lines at the largest interface
 *  scale. */
const LOW_SCREEN = 600;
/** Client px under the window for the chat of a shared game: three of its lines and the slot of its field. */
const CHAT_STRIP = 95;

/** Between two facts of the line under the verdict, each of which loses the full stop it has as a sentence. */
const FACT_SEPARATOR = ' · ';
const FULL_STOP = /[.。]$/;

/** What stands over everything else in the window. */
export interface ResultHead {
  readonly title: string;
  /** The title's colour. */
  readonly outcome: MatchOutcome;
  /** The line under the title: how the match ended, the map, the time. */
  readonly facts: string;
  /** Muted, at the other end of the head. */
  readonly aside: string | null;
}

/** The facts of a match as one line; null leaves one out. */
export const resultFacts = (facts: readonly (string | null)[]): string =>
  facts
    .filter((fact): fact is string => fact !== null && fact !== '')
    .map((fact) => fact.replace(FULL_STOP, ''))
    .join(FACT_SEPARATOR);

/** The part of the window that takes what height the screen leaves it. */
export interface ResultFlexiblePart {
  readonly element: HTMLElement;
  /** Lay out in a box of design px; what does not fit its height makes the content scroll. */
  fit(box: PlaneSize): void;
}

/** The window a match ends in: the verdict, what there is to say of it, and the ways out. The first and the
 *  last stay on screen where the content between them scrolls. */
export interface ResultWindow {
  readonly backdrop: HTMLElement;
  readonly plane: HTMLElement;
  /** The framed window. */
  readonly element: HTMLElement;
  readonly content: HTMLElement;
  /** Over the ways out, always in view. */
  readonly foot: HTMLElement;
  readonly actions: HTMLElement;
  /** Gives up a strip of the screen under the window, for the chat; answers its place there. */
  makeChatPlace(): HTMLElement;
  setHead(head: ResultHead): void;
  /** Show the window, from then on fitted to its screen and to what the rest of it takes; without `part`
   *  it is as narrow as its words. */
  open(part: ResultFlexiblePart | null): void;
  dispose(): void;
}

export function createResultWindow(
  hud: Pick<HudPlane, 'element' | 'currentScale'>,
  closeLabel: string,
): ResultWindow {
  const backdrop = element('div', 'on-system-backdrop on-result-backdrop');
  const plane = createHudPlane(hud.currentScale());
  plane.element.classList.add('on-system-plane');
  backdrop.append(plane.element);
  const frame = createHudWindow(plane.element, { title: '', closeLabel, width: PLAIN_WIDTH, headless: true });
  frame.element.querySelector('.on-window__close')?.remove();
  frame.element.classList.add('on-system-dialog', 'on-result');
  frame.element.setAttribute('role', 'alertdialog');
  frame.element.setAttribute('aria-modal', 'true');
  frame.element.tabIndex = -1;

  const head = element('header', 'on-result__head');
  const heading = element('div', 'on-result__heading');
  const title = element('h2', 'on-result__title');
  const facts = element('p', 'on-result__facts');
  facts.setAttribute('role', 'status');
  const aside = element('p', 'on-result__aside');
  heading.append(title, facts);
  head.append(heading, aside);
  const content = element('div', 'on-result__content');
  const foot = element('div', 'on-result__foot');
  const actions = element('div', 'on-result__actions');
  foot.append(actions);
  frame.body.append(head, content, foot);

  let flexible: ResultFlexiblePart | null = null;
  let chatStrip = 0;
  const fit = (): void => {
    const { clientWidth } = plane.element;
    const height = plane.element.clientHeight - chatStrip / plane.currentScale();
    const width = Math.min(
      flexible === null ? PLAIN_WIDTH : MAX_WIDTH,
      Math.max(0, clientWidth - 2 * SCREEN_MARGIN),
    );
    frame.element.style.width = `${width}px`;
    frame.element.classList.toggle('on-result--low', height < LOW_SCREEN);
    if (flexible === null) return;
    // Everything but the part itself, however its words wrap in this language and at this width.
    const others =
      frame.element.offsetHeight -
      content.offsetHeight +
      content.scrollHeight -
      flexible.element.offsetHeight;
    flexible.fit({ width: flexible.element.clientWidth, height: height - 2 * SCREEN_MARGIN - others });
  };
  const resize = new ResizeObserver(() => {
    void plane.setUiScale(hud.currentScale());
    fit();
  });

  return {
    backdrop,
    plane: plane.element,
    element: frame.element,
    content,
    foot,
    actions,
    makeChatPlace() {
      chatStrip = CHAT_STRIP;
      backdrop.classList.add('on-result-backdrop--chat');
      backdrop.style.setProperty('--result-chat', `${chatStrip}px`);
      const place = element('div', 'on-result-chat');
      backdrop.append(place);
      return place;
    },
    setHead(next) {
      setAttribute(frame.element, 'aria-label', next.title);
      if (frame.element.dataset.result !== next.outcome) frame.element.dataset.result = next.outcome;
      write(title, next.title);
      write(facts, next.facts);
      setHidden(facts, next.facts === '');
      write(aside, next.aside ?? '');
      setHidden(aside, next.aside === null);
    },
    open(part) {
      flexible = part;
      frame.open();
      fit();
      const rest = [...content.children].filter((child) => child !== part?.element);
      for (const node of [hud.element, head, foot, ...rest]) resize.observe(node);
    },
    dispose() {
      resize.disconnect();
      backdrop.remove();
    },
  };
}
