import { STAGES, type StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { type PaneState, STAGE_LAYOUT } from './layout.js';

export interface StagePanels {
  readonly element: HTMLElement;
  show(stage: StageId): void;
  /** Name what the wide stages' map buttons do now. */
  setPane(state: PaneState): void;
  /** Hand the keyboard to the open wide stage's map button. */
  focusPaneButton(stage: StageId): void;
  /** Hand the keyboard to the first control of `stage` a Tab reaches, without the ring a key gives it,
   *  so the arrows go on panning the map until a key walks there; false when the stage has none. */
  focusFirst(stage: StageId): boolean;
}

/** The controls a Tab stops at. */
const TAB_STOPS = 'button, input, select, textarea, [tabindex]';

/** What a stage puts in its panel: its body, controls of its own in its header, and a foot under the
 *  body that stays while the body scrolls. */
export interface StageContent {
  readonly body: HTMLElement;
  readonly head?: HTMLElement;
  readonly foot?: HTMLElement;
}

/** A wide stage's map button. */
interface PaneButton {
  readonly toggle: HTMLButtonElement;
  readonly label: HTMLElement;
}

/** A titled note on parchment: a tab's introduction, or what an empty list waits for. */
export function noteCard(title: string, text: string): HTMLElement {
  const card = element('div', 'editor-stage__note');
  const heading = element('p', 'editor-stage__note-title');
  write(heading, title);
  const note = element('p', '');
  write(note, text);
  card.append(heading, note);
  return card;
}

/**
 * The panel of every stage: its name and what it holds, then its content from `contents`, with the
 * controls a stage keeps in its header. A wide stage's header carries the button that shows or hides
 * its map pane.
 */
export function createStagePanels(
  words: EditorMessages,
  onPaneButton: () => void,
  contents: Readonly<Record<StageId, StageContent>>,
): StagePanels {
  const panel = element('aside', 'on-panel editor-panel');
  const paneButtons = new Map<StageId, PaneButton>();
  const sections = STAGES.map((stage) => {
    const wide = STAGE_LAYOUT[stage] === 'wide';
    const section = element('section', 'editor-stage');
    section.setAttribute('aria-label', words[stage].name);
    const head = element('header', 'editor-stage__head');
    const heading = element('div', 'editor-stage__heading');
    const title = element('h2', 'on-window__title on-window__title--compact');
    write(title, words[stage].name);
    const summary = element('p', 'on-window__subtitle');
    write(summary, words[stage].summary);
    heading.append(title, summary);
    head.append(heading);
    const content = contents[stage];
    if (content.head !== undefined) {
      content.head.classList.add('editor-stage__tools');
      head.append(content.head);
    }
    if (wide) {
      const toggle = button('on-button editor-stage__pane', GLYPH.map);
      const label = element('span', '');
      toggle.append(label);
      toggle.addEventListener('click', onPaneButton);
      head.append(toggle);
      paneButtons.set(stage, { toggle, label });
    }
    section.append(head, content.body, ...(content.foot === undefined ? [] : [content.foot]));
    panel.append(section);
    return { stage, section };
  });
  return {
    element: panel,
    show(stage) {
      for (const { stage: own, section } of sections) setHidden(section, own !== stage);
    },
    setPane(state) {
      for (const { label } of paneButtons.values()) {
        write(label, state === 'open' ? words.shell.hideMap : words.shell.showMap);
      }
    },
    focusPaneButton(stage) {
      paneButtons.get(stage)?.toggle.focus();
    },
    focusFirst(stage) {
      const section = sections.find((one) => one.stage === stage)?.section;
      const first = [...(section?.querySelectorAll<HTMLElement>(TAB_STOPS) ?? [])].find(
        (control) =>
          control.tabIndex >= 0 && !control.matches(':disabled') && control.closest('[hidden]') === null,
      );
      first?.focus({ preventScroll: true, focusVisible: false });
      return first !== undefined;
    },
  };
}
