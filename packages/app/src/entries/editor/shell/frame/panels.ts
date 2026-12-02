import { STAGES, type StageId } from '@open-northland/editor/model';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';

export interface StagePanels {
  readonly element: HTMLElement;
  show(stage: StageId): void;
  /** Whether `stage`'s panel may stretch over the map. */
  stretches(stage: StageId): boolean;
  /** Hand the keyboard to the first control of `stage` a Tab reaches, without the ring a key gives it,
   *  so the arrows go on panning the map until a key walks there; false when the stage has none. */
  focusFirst(stage: StageId): boolean;
  /** Put the keyboard in the first search field `stage` shows, its text selected; false where it shows
   *  none. */
  focusSearch(stage: StageId): boolean;
}

/** The controls a Tab stops at. */
const TAB_STOPS = 'button, input, select, textarea, [tabindex]';
const SEARCH_FIELDS = 'input[type="search"]';

/** What a stage puts in its panel: its body, controls of its own in its header, and a foot under the
 *  body that stays while the body scrolls. */
export interface StageContent {
  readonly body: HTMLElement;
  readonly head?: HTMLElement;
  readonly foot?: HTMLElement;
  /** The stage works mostly in lists and forms, not on the map: its panel may stretch over the whole map. */
  readonly stretches?: true;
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
 * controls a stage keeps in its header.
 */
export function createStagePanels(
  words: EditorMessages,
  contents: Readonly<Record<StageId, StageContent>>,
): StagePanels {
  const panel = element('aside', 'on-panel editor-panel');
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
    const content = contents[stage];
    if (content.head !== undefined) {
      content.head.classList.add('editor-stage__tools');
      head.append(content.head);
    }
    section.append(head, content.body, ...(content.foot === undefined ? [] : [content.foot]));
    panel.append(section);
    return { stage, section };
  });
  const sectionOf = (stage: StageId): HTMLElement | undefined =>
    sections.find((one) => one.stage === stage)?.section;
  return {
    element: panel,
    show(stage) {
      for (const { stage: own, section } of sections) setHidden(section, own !== stage);
    },
    stretches: (stage) => contents[stage].stretches === true,
    focusFirst(stage) {
      const section = sectionOf(stage);
      const first = [...(section?.querySelectorAll<HTMLElement>(TAB_STOPS) ?? [])].find(
        (control) =>
          control.tabIndex >= 0 && !control.matches(':disabled') && control.closest('[hidden]') === null,
      );
      first?.focus({ preventScroll: true, focusVisible: false });
      return first !== undefined;
    },
    focusSearch(stage) {
      const field = [...(sectionOf(stage)?.querySelectorAll<HTMLInputElement>(SEARCH_FIELDS) ?? [])].find(
        (input) =>
          !input.disabled &&
          input.closest('[hidden]') === null &&
          // A field a stylesheet hides counts as none; a document without layout shows every field.
          (typeof input.checkVisibility !== 'function' || input.checkVisibility()),
      );
      field?.focus();
      field?.select();
      return field !== undefined;
    },
  };
}
