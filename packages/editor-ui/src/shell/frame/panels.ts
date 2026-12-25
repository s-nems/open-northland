import { STAGES, type StageId } from '@open-northland/editor/model';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { closeListsWithin } from '@open-northland/ui/parts/dropdown';
import type { EditorMessages } from '../../i18n/index.js';

/** The tool panels beside the map and the texts stage. */
export const TOOL_PANELS = ['peoples', 'items', 'converter', 'balance'] as const;
export type ToolPanelId = (typeof TOOL_PANELS)[number];

/** A panel the frame can show: a map stage's or one of the tool panels. */
export type PanelId = StageId | ToolPanelId;

/** Whether `id` is a tool panel, which keeps the map stage open behind it. */
export function isToolPanel(id: PanelId): id is ToolPanelId {
  return (TOOL_PANELS as readonly PanelId[]).includes(id);
}

export interface StagePanels {
  readonly element: HTMLElement;
  show(stage: PanelId): void;
  /** Whether `stage`'s panel may stretch over the map. */
  stretches(stage: PanelId): boolean;
  /** Hand the keyboard to the first control of `stage` a Tab reaches, without the ring a key gives it,
   *  so the arrows go on panning the map until a key walks there; false when the stage has none. */
  focusFirst(stage: PanelId): boolean;
  /** Put the keyboard in the first search field `stage` shows, its text selected; false where it shows
   *  none. */
  focusSearch(stage: PanelId): boolean;
}

/** The controls a Tab stops at. */
const TAB_STOPS = 'button, input, select, textarea, [tabindex]';
const SEARCH_FIELDS = 'input[type="search"]';

/** What a stage puts in its panel: its body and a foot under the body that stays while the body
 *  scrolls. */
export interface StageContent {
  readonly body: HTMLElement;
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
 * The panel of every stage: its name and what it holds, then its content from `contents`.
 */
export function createStagePanels(
  words: EditorMessages,
  contents: Readonly<Record<PanelId, StageContent>>,
): StagePanels {
  const panel = element('aside', 'on-panel editor-panel');
  const ids: readonly PanelId[] = [...STAGES, ...TOOL_PANELS];
  const sections = ids.map((stage) => {
    const section = element('section', 'editor-stage');
    const name = isToolPanel(stage) ? words[stage].title : words[stage].name;
    const summary = isToolPanel(stage) ? words[stage].subtitle : words[stage].summary;
    section.setAttribute('aria-label', name);
    const head = element('header', 'editor-stage__head');
    const heading = element('div', 'editor-stage__heading');
    const title = element('h2', 'on-window__title on-window__title--compact');
    write(title, name);
    const text = element('p', 'on-window__subtitle');
    write(text, summary);
    heading.append(title, text);
    head.append(heading);
    const content = contents[stage];
    section.append(head, content.body, ...(content.foot === undefined ? [] : [content.foot]));
    panel.append(section);
    return { stage, section };
  });
  const sectionOf = (stage: PanelId): HTMLElement | undefined =>
    sections.find((one) => one.stage === stage)?.section;
  return {
    element: panel,
    show(stage) {
      for (const { stage: own, section } of sections) {
        // A hidden stage keeps its layout, so its open lists would stay open out of sight.
        if (own !== stage && !section.hidden) closeListsWithin(section);
        setHidden(section, own !== stage);
      }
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
