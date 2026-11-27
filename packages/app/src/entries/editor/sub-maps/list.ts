import type { MapModel } from '@open-northland/editor/model';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { MapNames } from '../names.js';

/** The „Mapy podrzędne” list under the add-ons (UI.md "Dodatki"): each sub-map by its title and size,
 *  that they play in single-player only, and that adding and editing them is still being built. */
export interface SubMapList {
  readonly element: HTMLElement;
  /** Show the map's sub-maps as the meta document lists them now. */
  show(): void;
}

export function createSubMapList(
  words: EditorMessages['rules']['addons']['subMaps'],
  model: MapModel,
  names: MapNames,
): SubMapList {
  const root = element('div', 'editor-addons__sub-maps');
  const heading = element('h3', 'on-section');
  write(heading, words.heading);
  const note = element('p', 'editor-note');
  write(note, words.note);
  const rows = element('ul', 'editor-addons__entries');
  rows.setAttribute('aria-label', words.listLabel);
  const later = element('p', 'editor-note');
  write(later, words.later);
  root.append(heading, note, rows, later);
  let shown: unknown = null;
  return {
    element: root,
    show() {
      const listed = model.meta.subMaps;
      if (listed === shown) return;
      shown = listed;
      const items = listed.map(({ id }) => {
        const item = element('li', '');
        const terrain = model.subMaps.get(id)?.terrain;
        write(
          item,
          formatMessage(words.row, {
            title: names.subMap(id) ?? id,
            width: terrain?.width ?? 0,
            height: terrain?.height ?? 0,
          }),
        );
        return item;
      });
      if (items.length === 0) {
        const none = element('li', 'editor-note');
        write(none, words.none);
        items.push(none);
      }
      rows.replaceChildren(...items);
    },
  };
}
