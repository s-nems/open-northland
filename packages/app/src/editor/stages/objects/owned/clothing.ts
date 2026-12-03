import type { MapScopeModel } from '@open-northland/editor/model';
import { isFigure, type OwnedUnit } from '@open-northland/editor/objects';
import { groupOf } from '@open-northland/editor/players';
import { type GroupId, idNumber } from '@open-northland/map-format';
import { button, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { shownMapText } from '../../../shell/map-text.js';
import { type Clothing, clothingPicture } from '../../../units/clothing.js';
import { inspectorRow, type Section } from '../inspector/parts.js';

/** The key of the link into the group, which the way back gives the keyboard again. */
const KEY = 'unit.clothing';

export interface ClothingDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose groups dress its people. */
  readonly scope: MapScopeModel;
  readonly clothing: Clothing;
  /** Open group `id` in Reguły, the way back giving the keyboard to the control of key `at`. */
  readonly openGroup: (id: GroupId, at: string) => void;
}

/**
 * „Strój” of a placed person or monster: his picture in the look the game dresses him in and its name, with the link
 * into the group that sets it, or, out of any people group, where a look is set. The look belongs to the
 * group, so it is chosen there.
 */
export function clothingSection(deps: ClothingDeps): Section<OwnedUnit> {
  const own = deps.words.objects.clothing;
  return (unit) => {
    if (!isFigure(unit)) return null;
    const { script } = deps.scope;
    const id = groupOf(unit);
    const group = script.groups.find((each) => each.id === id && each.kind === 'people');
    const worn = group?.kind === 'people' ? (group.palettes ?? []) : [];
    const figure = deps.clothing.figureOf([unit], script);
    const parts: HTMLElement[] = [clothingPicture(deps.clothing, figure, worn)];
    if (group === undefined) parts.push(noteLine(own.noGroup));
    else {
      const link = button('editor-link');
      const name =
        group.label === undefined
          ? formatMessage(deps.words.objects.groupQuestion.numbered, { number: idNumber(group.id) })
          : shownMapText(group.label);
      write(link, formatMessage(own.change, { group: name }));
      link.setAttribute(KEY_ATTRIBUTE, KEY);
      link.addEventListener('click', () => deps.openGroup(group.id, KEY));
      parts.push(link);
    }
    return { id: 'clothing', title: own.section, rows: [inspectorRow(own.title, parts)] };
  };
}
