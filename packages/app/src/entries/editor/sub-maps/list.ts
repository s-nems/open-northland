import type { SubMapId } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { button, element, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import { subMapName } from './name.js';

export interface SubMapListDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The sub-map the view shows, null for the main map. */
  readonly shown: SubMapId | null;
  /** Shows sub-map `subMap` in place of the one shown. */
  readonly open: (subMap: SubMapId) => void;
}

/** The „Mapy podrzędne” list under the add-ons (UI.md "Dodatki"). */
export interface SubMapList {
  readonly element: HTMLElement;
  dispose(): void;
}

/**
 * The map's sub-maps, each by its name and size with „Edytuj”, which shows it, and that they play in
 * single-player only. It follows the meta document, an undo included.
 */
export function createSubMapList(deps: SubMapListDeps): SubMapList {
  const { model } = deps;
  const own = deps.words.subMaps.list;
  const root = element('div', 'editor-addons__sub-maps');
  const heading = element('h3', 'on-section');
  write(heading, own.heading);
  const note = element('p', 'editor-note');
  write(note, own.note);
  const rows = element('ul', 'editor-addons__entries editor-submaps');
  rows.setAttribute('aria-label', own.listLabel);
  root.append(heading, note, rows);
  let shown: unknown = null;
  const show = (): void => {
    const listed = model.meta.subMaps;
    if (listed === shown) return;
    shown = listed;
    const language = mapTextLanguage(currentLocale());
    const items = listed.map(({ id }) => {
      const item = element('li', 'editor-submaps__row');
      const name = element('span', 'editor-submaps__name');
      write(
        name,
        shownMapText(subMapName(model.meta, id, language, deps.words.rules.slots.subMapApart) ?? id),
      );
      const size = element('span', 'editor-note editor-submaps__size');
      const terrain = model.subMaps.get(id)?.terrain;
      write(size, formatMessage(own.size, { width: terrain?.width ?? 0, height: terrain?.height ?? 0 }));
      const edit = button('on-button editor-submaps__edit');
      const here = id === deps.shown;
      write(edit, own.edit);
      setTip(edit, here ? own.shown : own.editTip);
      setDisabled(edit, here);
      edit.addEventListener('click', () => {
        if (!here) deps.open(id);
      });
      item.append(name, size, edit);
      return item;
    });
    if (items.length === 0) {
      const none = element('li', 'editor-note');
      write(none, own.none);
      items.push(none);
    }
    rows.replaceChildren(...items);
  };
  show();
  const stop = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') show();
  });
  return { element: root, dispose: stop };
}
