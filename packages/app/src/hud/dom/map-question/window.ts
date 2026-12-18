import type { UiCue } from '@open-northland/audio';
import { BUTTON_ICONS, type ButtonIcon } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { buttonIconMarkup } from '@open-northland/ui/parts/button-icon';
import { element } from '@open-northland/ui/parts/dom';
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
  /** Open on `view`, or shut for null; `enabled` false greys the answers of a viewer who gives no orders. */
  show(view: MapQuestionView | null, enabled: boolean): void;
  dispose(): void;
}

/** Design px. */
const WINDOW_WIDTH = 420;

/** The window is built at the first question shown: a map that asks nothing carries none. */
export function createMapQuestionWindow(deps: MapQuestionWindowDeps): MapQuestionWindow {
  let built: MapQuestionWindow | null = null;
  return {
    shown: () => built?.shown() ?? null,
    show(view, enabled) {
      if (view === null && built === null) return;
      built ??= buildWindow(deps);
      built.show(view, enabled);
    },
    dispose: () => built?.dispose(),
  };
}

function buildWindow(deps: MapQuestionWindowDeps): MapQuestionWindow {
  const copy = messages().hud.mapQuestions;
  const window = createHudWindow(deps.plane, { title: '', closeLabel: copy.later, width: WINDOW_WIDTH });
  window.element.classList.add('on-window--map-question');
  window.element.setAttribute('role', 'dialog');
  const title = window.element.querySelector('.on-window__title');
  const picture = element('img', 'on-map-question__picture');
  picture.alt = '';
  const text = element('p', 'on-map-question__text');
  const words = element('div', 'on-map-question__words');
  words.append(picture, text);
  const list = element('div', 'on-map-question__answers');
  window.body.append(words, list);
  let shown: MapQuestionView | null = null;
  let built = '';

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
    show(view, enabled) {
      shown = view;
      if (view === null) {
        window.close();
        return;
      }
      const key = `${enabled}|${JSON.stringify(view)}`;
      if (key !== built) {
        built = key;
        if (title !== null) title.textContent = view.title;
        window.element.setAttribute('aria-label', view.title);
        text.innerHTML = markedTextMarkup(view.text ?? '');
        text.hidden = view.text === null;
        picture.hidden = view.pictureUrl === null;
        if (view.pictureUrl !== null) picture.src = view.pictureUrl;
        words.hidden = view.text === null && view.pictureUrl === null;
        list.innerHTML = view.answers
          .map(
            (answer, at) =>
              `<button type="button" class="on-act on-map-question__answer" data-answer="${at}"${enabled ? '' : ' aria-disabled="true"'}>${
                answer.icon === null
                  ? ''
                  : buttonIconMarkup(BUTTON_ICONS.indexOf(answer.icon), 'on-act__icon')
              }<span class="on-act__caption">${markedTextMarkup(answer.caption)}</span></button>`,
          )
          .join('');
      }
      if (!window.isOpen()) {
        window.open();
        list.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      }
    },
    dispose: () => window.dispose(),
  };
}
