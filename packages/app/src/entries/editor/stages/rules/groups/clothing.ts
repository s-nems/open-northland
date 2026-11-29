import type { Group, ScriptDocument, Unit } from '@open-northland/data/map-format';
import { type ScriptEdit, setGroupPalettes } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { type Clothing, createClothingPick } from '../../../units/clothing.js';

/** The key of the pick and its tiles, which the keyboard finds again once they are drawn anew. */
const KEY = 'group.clothing';

export interface GroupClothingDeps {
  /** The editor's frame, which the choice's popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly words: EditorMessages['objects']['clothing'];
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
 * „Strój” of a people group: what the game dresses each person of the group the map places in, its first
 * person drawn in it, with the whole choice a click away; each pick one undo step. Under it, that the game
 * picks some shades for each person.
 */
export function createGroupClothing(deps: GroupClothingDeps): GroupClothing {
  const { words } = deps;
  const root = element('section', 'editor-group__clothing');
  const heading = element('h4', 'on-section');
  write(heading, words.title);
  const lead = element('p', 'editor-note');
  write(lead, words.lead);
  let shown: Group | null = null;
  const pick = createClothingPick(deps.frame, deps.clothing, words, KEY, (recipes) => {
    if (shown !== null) deps.commit(setGroupPalettes(deps.script(), shown.id, recipes));
  });
  const random = element('p', 'editor-note');
  write(random, words.random);
  root.append(heading, lead, pick.element, random);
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
