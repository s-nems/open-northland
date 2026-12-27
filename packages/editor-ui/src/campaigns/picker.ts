import { button, element, write } from '@open-northland/ui/parts/dom';
import { hasWords, searchWords } from '@open-northland/ui/parts/name-search';
import { openEditorDialog } from '../controls/dialog.js';
import { noteLine } from '../controls/note.js';
import { createSearchField } from '../controls/search-field.js';
import type { EditorMessages } from '../i18n/index.js';
import type { CampaignMap } from './maps.js';

/** Design px, an editor design value. */
const PICKER_WIDTH = 560;

/** The maps a campaign does not hold yet, with a search; a press adds one and closes the dialog. */
export function pickCampaignMap(deps: {
  readonly words: EditorMessages;
  readonly scale: number;
  readonly maps: readonly CampaignMap[];
  readonly add: (mapId: string) => void;
  readonly closed: () => void;
}): void {
  const own = deps.words.campaigns.picker;
  const dialog = openEditorDialog({
    title: own.title,
    width: PICKER_WIDTH,
    scale: deps.scale,
    closed: deps.closed,
  });
  const list = element('ul', 'editor-campaigns__picklist');
  const search = createSearchField(own.search, 'editor-campaigns__search', () => draw());
  const row = (map: CampaignMap): HTMLElement => {
    const item = element('li', '');
    const pick = button('editor-campaigns__pick');
    pick.dataset.mapId = map.id;
    const name = element('b', 'editor-maptext');
    write(name, map.name);
    pick.append(name);
    if (map.own) {
      const mine = element('span', '');
      write(mine, own.own);
      pick.append(mine);
    }
    pick.addEventListener('click', () => {
      dialog.close();
      deps.add(map.id);
    });
    item.append(pick);
    return item;
  };
  const draw = (): void => {
    const sought = searchWords(search.input.value);
    const shown = deps.maps.filter(
      (map) => sought.length === 0 || hasWords(`${map.name}\n${map.id}`, sought),
    );
    list.replaceChildren(...(shown.length === 0 ? [noteLine(own.none)] : shown.map(row)));
  };
  dialog.body.append(search.element, list);
  draw();
  search.input.focus();
}
