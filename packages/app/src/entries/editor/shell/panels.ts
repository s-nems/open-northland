import { STAGES, type StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { STAGE_LAYOUT } from './layout.js';

export interface StagePanels {
  readonly element: HTMLElement;
  show(stage: StageId): void;
  /** Name what the wide stages' map buttons do now. */
  setPaneOpen(open: boolean): void;
}

/**
 * The panel of every stage: its name and what it holds, then its content. A stage whose tools are not
 * built yet says so in its body, and says what the author can do meanwhile. A wide stage's header
 * carries the button that shows or hides its map pane.
 */
export function createStagePanels(words: EditorMessages, onPaneButton: () => void): StagePanels {
  const panel = element('aside', 'on-panel editor-panel');
  const paneLabels: HTMLElement[] = [];
  const sections = STAGES.map((stage) => {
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
    if (STAGE_LAYOUT[stage] === 'wide') {
      const toggle = button('on-button editor-stage__pane', GLYPH.map);
      const label = element('span', '');
      toggle.append(label);
      toggle.addEventListener('click', onPaneButton);
      paneLabels.push(label);
      head.append(toggle);
    }
    const body = element('div', 'editor-stage__body');
    const note = element('div', 'editor-stage__note');
    const noteTitle = element('p', 'editor-stage__note-title');
    write(noteTitle, words.shell.notBuiltTitle);
    const noteText = element('p', '');
    write(noteText, words.shell.notBuilt);
    note.append(noteTitle, noteText);
    body.append(note);
    section.append(head, body);
    panel.append(section);
    return { stage, section };
  });
  return {
    element: panel,
    show(stage) {
      for (const { stage: own, section } of sections) setHidden(section, own !== stage);
    },
    setPaneOpen(open) {
      for (const label of paneLabels) write(label, open ? words.shell.hideMap : words.shell.showMap);
    },
  };
}
