import type { UiCue } from '@open-northland/audio';
import { BUTTON_ICONS, type ButtonIcon } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { buttonIconMarkup } from '@open-northland/ui/parts/button-icon';
import { element, setAttribute, setHidden, write } from '@open-northland/ui/parts/dom';
import { markedTextMarkup } from '@open-northland/ui/parts/marked-text';
import { createHudWindow } from '@open-northland/ui/window';

/** One question the map asks the viewer, in words. */
export interface MapQuestionView {
  /** The question's index in the script's questions. */
  readonly question: number;
  readonly title: string;
  readonly text: string | null;
  /** The picture beside the words; null for none, or one not read yet. */
  readonly pictureUrl: string | null;
  readonly answers: readonly { readonly caption: string; readonly icon: ButtonIcon | null }[];
}

/** Who put the question before the player: they from its mark, or a rule as it asked. */
export type QuestionOpener = 'player' | 'rule';

export interface MapQuestionWindowDeps {
  readonly plane: HTMLElement;
  /** A press of answer `answer`, by its place, of the question shown. */
  readonly onPick: (question: number, answer: number) => void;
  /** The player shut the window without picking; the question stays open. */
  readonly onDismiss: () => void;
  readonly cue: (cue: UiCue) => void;
}

/** The window a question of the map opens in: its heading, its text and one row per answer. */
export interface MapQuestionWindow {
  /** The question shown; null while the window is shut. */
  shown(): number | null;
  /**
   * Open on `view`, or shut for null; `enabled` false greys the answers of a viewer who gives no orders.
   * A view unchanged by identity, with the same `enabled`, writes nothing.
   */
  show(view: MapQuestionView | null, enabled: boolean, opener: QuestionOpener): void;
  dispose(): void;
}

/** Design px. */
const WINDOW_WIDTH = 420;

/** The window is built at the first question shown: a map that asks nothing carries none. */
export function createMapQuestionWindow(deps: MapQuestionWindowDeps): MapQuestionWindow {
  let built: MapQuestionWindow | null = null;
  return {
    shown: () => built?.shown() ?? null,
    show(view, enabled, opener) {
      if (view === null && built === null) return;
      built ??= buildWindow(deps);
      built.show(view, enabled, opener);
    },
    dispose: () => built?.dispose(),
  };
}

/** Whether the keyboard rests on the page or the map, so a window a rule opens may take it: a field
 *  being typed into keeps it. */
const focusIdle = (doc: Document): boolean => {
  const active = doc.activeElement;
  return (
    active === null ||
    active === doc.body ||
    active === doc.documentElement ||
    active instanceof HTMLCanvasElement
  );
};

function buildWindow(deps: MapQuestionWindowDeps): MapQuestionWindow {
  const copy = messages().hud.mapQuestions;
  const window = createHudWindow(deps.plane, { title: '', closeLabel: copy.later, width: WINDOW_WIDTH });
  window.element.classList.add('on-window--map-question');
  window.element.setAttribute('role', 'dialog');
  const doc = window.element.ownerDocument;
  const title = window.element.querySelector('.on-window__title');
  const picture = element('img', 'on-map-question__picture');
  picture.alt = '';
  const text = element('p', 'on-map-question__text');
  const words = element('div', 'on-map-question__words');
  words.append(picture, text);
  const list = element('div', 'on-map-question__answers');
  window.body.append(words, list);
  let shown: MapQuestionView | null = null;
  /** What the parts were last written from. */
  let writtenView: MapQuestionView | null = null;
  let writtenText: string | null = null;
  let writtenAnswers: MapQuestionView['answers'] | null = null;
  let writtenEnabled = false;

  const focusAnswer = (at: number): void => {
    const answers = list.querySelectorAll<HTMLElement>('[data-answer]');
    answers[Math.min(at, answers.length - 1)]?.focus({ preventScroll: true });
  };

  /** Writes the parts `view` changed; answers whether the answer rows were made anew. */
  const paint = (view: MapQuestionView, enabled: boolean): boolean => {
    if (view === writtenView && enabled === writtenEnabled) return false;
    writtenView = view;
    if (title !== null) write(title, view.title);
    setAttribute(window.element, 'aria-label', view.title);
    if (view.text !== writtenText) {
      writtenText = view.text;
      text.innerHTML = markedTextMarkup(view.text ?? '');
    }
    setHidden(text, view.text === null);
    if (view.pictureUrl !== null && picture.getAttribute('src') !== view.pictureUrl)
      picture.src = view.pictureUrl;
    setHidden(picture, view.pictureUrl === null);
    setHidden(words, view.text === null && view.pictureUrl === null);
    if (view.answers === writtenAnswers && enabled === writtenEnabled) return false;
    writtenAnswers = view.answers;
    writtenEnabled = enabled;
    list.innerHTML = view.answers
      .map(
        (answer, at) =>
          `<button type="button" class="on-act on-map-question__answer" data-answer="${at}"${enabled ? '' : ' aria-disabled="true"'}>${
            answer.icon === null ? '' : buttonIconMarkup(BUTTON_ICONS.indexOf(answer.icon), 'on-act__icon')
          }<span class="on-act__caption">${markedTextMarkup(answer.caption)}</span></button>`,
      )
      .join('');
    return true;
  };

  window.onDismiss(() => {
    shown = null;
    deps.onDismiss();
  });
  list.addEventListener('click', (event) => {
    const control =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-answer]') : null;
    if (control === null || shown === null) return;
    if (control.getAttribute('aria-disabled') === 'true') {
      deps.cue('fail');
      return;
    }
    deps.cue('confirm');
    deps.onPick(shown.question, Number(control.dataset.answer));
  });
  window.element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    window.dismiss();
  });

  return {
    shown: () => shown?.question ?? null,
    show(view, enabled, opener) {
      const before = shown;
      shown = view;
      if (view === null) {
        if (window.isOpen()) window.close();
        return;
      }
      const active = doc.activeElement;
      const answering =
        active instanceof HTMLElement && list.contains(active) ? Number(active.dataset.answer) : null;
      const remade = paint(view, enabled);
      if (!window.isOpen()) {
        window.open();
        if (opener === 'player' || focusIdle(doc)) focusAnswer(0);
      } else if (remade && answering !== null) {
        // The rows under the player's keyboard were made anew: the next question starts at its first.
        focusAnswer(before?.question === view.question ? answering : 0);
      }
    },
    dispose: () => window.dispose(),
  };
}
