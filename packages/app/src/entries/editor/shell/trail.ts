import type { StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import {
  button,
  element,
  removeAttribute,
  setAttribute,
  setHidden,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';

/** A step the trail offers before its way back, such as the Check walk's „Następny”. */
export interface TrailStep {
  readonly label: string;
  /** Names the key that does the same. */
  readonly tip: string;
  readonly run: () => void;
}

/** What an entry offers besides its label: steps, and a way back of its own. */
export interface TrailWays {
  readonly steps: readonly TrailStep[];
  /** Taken in place of opening the origin stage, such as „Wróć do listy”. */
  readonly back: { readonly label: string; readonly run: () => void };
  /** What the entry is about, such as the problem walked to: the label's tooltip and part of its name. */
  readonly about?: string;
}

/** One entry of the trail, which a newer entry or the way back takes the trail from. */
export interface TrailEntry {
  /** Whether the entry still holds the trail. */
  readonly current: boolean;
  /** Write the label again, if the entry still holds the trail. */
  relabel(text: string, about?: string): void;
  /** Hand the keyboard to the label, which says where the author stands. */
  focus(): void;
  /** Take the trail away, if the entry still holds it: the author is back where it leads. */
  leave(): void;
}

/**
 * The one slot of the status bar that answers "where did I come from" (UI.md "Toasts and the trail"):
 * a bold label, optional steps, the way back and a close button. A new entry replaces the old one; the
 * trail leaves when the author takes the way back, closes it, or reaches its origin stage by any other
 * way. Its buttons stay the same elements from entry to entry, so the keyboard stays on a step taken.
 */
export interface Trail {
  show(text: string, origin: StageId, ways?: TrailWays): TrailEntry;
  /** The author is on `stage` now. */
  stageOpened(stage: StageId): void;
  readonly element: HTMLElement;
}

/** `closed` is told when the author closed the trail, whose button the keyboard was on. */
export function createTrail(
  words: EditorMessages['shell'],
  stageName: (stage: StageId) => string,
  openStage: (stage: StageId) => void,
  closed: () => void,
): Trail {
  const slot = element('div', 'editor-trail');
  slot.setAttribute('role', 'navigation');
  slot.setAttribute('aria-label', words.trailLabel);
  const label = element('span', 'editor-trail__text');
  label.tabIndex = -1;
  const steps: HTMLButtonElement[] = [];
  const runs: (() => void)[] = [];
  const back = button('editor-trail__way');
  const close = button('editor-trail__close', GLYPH.close);
  close.setAttribute('aria-label', words.trailClose);
  setTip(close, words.trailClose);
  slot.append(label, back, close);
  let origin: StageId | null = null;
  let goBack: (() => void) | null = null;
  /** Which entry holds the trail; none while it is hidden. */
  let holder = 0;
  let entries = 0;
  const clear = (): void => {
    origin = null;
    holder = 0;
    setHidden(slot, true);
  };
  const writeLabel = (text: string, about: string | undefined): void => {
    write(label, text);
    if (about === undefined) {
      removeAttribute(label, 'aria-label');
      setTip(label, '');
      return;
    }
    setAttribute(label, 'aria-label', formatMessage(words.trailAbout, { text, about }));
    setTip(label, about);
  };
  const stepButton = (at: number): HTMLButtonElement => {
    const held = steps[at];
    if (held !== undefined) return held;
    const step = button('editor-trail__way');
    step.addEventListener('click', () => runs[at]?.());
    back.before(step);
    steps.push(step);
    return step;
  };
  // The way back of its own leads within a stage, which no stage change reports.
  back.addEventListener('click', () => {
    const run = goBack;
    if (run === null) {
      if (origin !== null) openStage(origin);
      return;
    }
    clear();
    run();
  });
  close.addEventListener('click', () => {
    clear();
    closed();
  });
  clear();
  return {
    element: slot,
    show(text, from, ways) {
      origin = from;
      goBack = ways?.back.run ?? null;
      writeLabel(text, ways?.about);
      const offered = ways?.steps ?? [];
      offered.forEach(({ label: name, tip, run }, at) => {
        const step = stepButton(at);
        write(step, name);
        setTip(step, tip);
        runs[at] = run;
        setHidden(step, false);
      });
      for (const step of steps.slice(offered.length)) setHidden(step, true);
      write(back, ways?.back.label ?? formatMessage(words.trailBack, { stage: stageName(from) }));
      setHidden(slot, false);
      entries += 1;
      holder = entries;
      const own = holder;
      return {
        get current() {
          return holder === own;
        },
        relabel(next, about) {
          if (holder === own) writeLabel(next, about);
        },
        focus() {
          if (holder === own) label.focus();
        },
        leave() {
          if (holder === own) clear();
        },
      };
    },
    stageOpened(stage) {
      if (stage === origin) clear();
    },
  };
}
