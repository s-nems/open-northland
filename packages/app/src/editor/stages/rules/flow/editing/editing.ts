import type { RuleRefusal } from '@open-northland/editor/rules';
import { addFollowing, type RuleFlow, type ScriptEdit, type ScriptIndex } from '@open-northland/editor/rules';
import type { RuleId, ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { ArrowLayer } from '../arrows.js';
import { cardRect, editable, type FlowGrid } from '../layout.js';
import { createArrowPick } from './arrow-pick.js';
import { watchCardDrag } from './card-drag.js';
import { type CardTools, type CardToolsDeps, createCardTools } from './card-tools.js';
import { createLinkDrag } from './link-drag.js';
import './editing.css';

/** How the flow edits the script it shows: each gesture one step through `commit`. */
export interface FlowEdits {
  readonly index: ScriptIndex;
  script(): ScriptDocument;
  commit(edit: ScriptEdit): void;
  /** A new rule was refused: the rule ids ran out. */
  refused(why: RuleRefusal): void;
}

export interface FlowEditingDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly edits: FlowEdits;
  readonly root: HTMLElement;
  readonly canvas: HTMLElement;
  /** The layer over the cards for the controls that keep their size on screen at every zoom. */
  readonly controls: HTMLElement;
  readonly scroll: HTMLElement;
  readonly arrows: ArrowLayer;
  readonly grid: () => FlowGrid | null;
  readonly flow: () => RuleFlow | null;
  readonly open: () => RuleId | null;
  /** The rule whose card holds `node`. */
  readonly cardAt: (node: Element) => RuleId | undefined;
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** Open rule `id` with its form, as a click on its card does. */
  readonly select: (id: RuleId) => void;
  /** Put the keyboard in the open rule's name, its text selected. */
  readonly focusName: () => void;
  /** Bring the cards of `ids` into view after an edit, the first before the rest, and flash them. */
  readonly spotlight: (ids: readonly RuleId[]) => void;
  /** A link that switches a rule off was drawn: the flow draws such links from now on. */
  readonly offDrawn: () => void;
}

/** The flow's gestures at full cards and at rows: „Potem…”, drawing a link from a card's handle, selecting an
 *  arrow to take it out or hook its end onto another card, and dragging a card up or down its column
 *  or into or out of „Od początku”. */
export interface FlowEditing {
  /** The rule whose card the tools holding `node` stand over. */
  ruleAt(node: Element): RuleId | undefined;
  /** The pointer rests on rule `id`'s card, or on none. */
  hovered(id: RuleId | null): void;
  /** The grid, the flow or the open rule changed. */
  relaid(): void;
  /** End every drag and menu under way: the script they were judged on changed. */
  cancel(): void;
  /** Whether an arrow is selected. */
  linkSelected(): boolean;
  /** Let go of the selected arrow. */
  dropLink(): void;
  dispose(): void;
}

export function createFlowEditing(deps: FlowEditingDeps): FlowEditing {
  const { edits } = deps;
  let hovered: RuleId | null = null;
  let busy = false;
  const setBusy = (on: boolean): void => {
    busy = on;
    place();
  };
  const toolsDeps: CardToolsDeps = {
    words: deps.words,
    follow(id) {
      const made = addFollowing(edits.script(), edits.index, id);
      if (made.rule === null) {
        edits.refused(made.refused ?? 'noFreeId');
        return;
      }
      edits.commit(made);
      deps.select(made.rule);
      deps.spotlight([made.rule]);
      deps.focusName();
    },
    link: (id, event) => links.start(id, event),
  };
  // The open card keeps its tools, so its link handle shows without a hover; a hovered card has its own.
  const openTools = createCardTools(toolsDeps);
  const hoverTools = createCardTools(toolsDeps);
  deps.controls.append(hoverTools.element, openTools.element);
  const links = createLinkDrag({ ...deps, busy: setBusy });
  const arrows = createArrowPick({ ...deps, busy: setBusy });
  const drags = watchCardDrag({ ...deps, busy: setBusy });

  /** The tools over the open card and over another hovered one, at a level that edits while nothing
   *  drags. */
  function place(): void {
    const grid = deps.grid();
    const shown = busy || grid === null || !editable(grid.level) ? null : grid;
    const over = (tools: CardTools, id: RuleId | null): void => {
      const at = id === null ? undefined : shown?.places.get(id);
      tools.show(id, shown === null || at === undefined ? null : cardRect(shown, at));
    };
    const open = deps.open();
    over(openTools, open);
    over(hoverTools, hovered === open ? null : hovered);
  }

  function cancel(): void {
    links.cancel();
    drags.cancel();
    arrows.cancel();
  }

  return {
    ruleAt: (node) => openTools.ruleAt(node) ?? hoverTools.ruleAt(node),
    hovered(id) {
      if (id === hovered) return;
      hovered = id;
      place();
    },
    relaid() {
      arrows.relaid();
      place();
    },
    cancel,
    linkSelected: () => arrows.selected(),
    dropLink: () => arrows.clear(),
    dispose: cancel,
  };
}
