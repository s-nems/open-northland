import { type ScriptEdit, setGroupPalettes } from '@open-northland/editor/rules';
import type { Group, ScriptDocument, Unit } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { type Clothing, createClothingPick } from '../../../units/clothing.js';
import { explanationOf, sectionHead } from '../things/section.js';

/** The key of the pick and its tiles, which the keyboard finds again once they are drawn anew. */
const KEY = 'group.clothing';

export interface GroupClothingDeps {
  /** The editor's frame, which the choice's popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly words: EditorMessages['objects']['clothing'];
  readonly rules: EditorMessages['rules'];
  readonly clothing: Clothing;
  readonly script: () => ScriptDocument;
  /** The placed members of `group`, the first of whom the looks are shown on. */
  readonly members: (group: Group) => readonly Unit[];
  readonly commit: (edit: ScriptEdit) => void;
}

/** „Strój” of a people group's form. */
export interface GroupClothing {
  readonly element: HTMLElement;
  /** Show `group`'s look; nothing for a group of another kind. */
  show(group: Group): void;
  /** The choice's popover while it is open, which Esc closes. */
  popover(): { close(): void } | null;
}

/**
 * „Strój” of a people group: what the game dresses each person of the group in, placed or brought by a
 * spawn, its first placed person drawn in it, with the whole choice a click away; each pick one undo step.
 */
export function createGroupClothing(deps: GroupClothingDeps): GroupClothing {
  const { words } = deps;
  const root = element('section', 'editor-group__clothing');
  const head = sectionHead(words.title, explanationOf(deps.rules, words.title, words.lead, words.random));
  let shown: Group | null = null;
  const pick = createClothingPick(deps.frame, deps.clothing, words, KEY, (recipes) => {
    if (shown !== null) deps.commit(setGroupPalettes(deps.script(), shown.id, recipes));
  });
  root.append(head, pick.element);
  return {
    element: root,
    show(group) {
      shown = group;
      setHidden(root, group.kind !== 'people');
      if (group.kind !== 'people') return;
      const script = deps.script();
      pick.show(deps.clothing.figureOf(deps.members(group), script), group.palettes ?? [], script);
    },
    popover: () => pick.popover(),
  };
}
