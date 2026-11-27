import type { SubMapId } from '@open-northland/data/map-format';
import { MAX_TITLE_CHARS } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setDisabled, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import { createNote } from '../shell/note.js';
import { showStored, writeStored } from '../shell/stored-text.js';
import { OFFERED_DESCRIPTION_CHARS } from '../stages/texts/map-tab.js';
import type { SubMapActions } from './actions.js';
import './sub-maps.css';

export interface SubMapListDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The sub-map the view shows, null for the main map. */
  readonly shown: SubMapId | null;
  /** Shows sub-map `subMap` in place of the one shown. */
  readonly open: (subMap: SubMapId) => void;
  readonly actions: SubMapActions;
}

/** The „Mapy podrzędne” list under the add-ons (UI.md "Dodatki"). */
export interface SubMapList {
  readonly element: HTMLElement;
  dispose(): void;
}

/** One row's controls, kept while its sub-map is listed, so the keyboard stays in it. */
interface Row {
  readonly item: HTMLElement;
  readonly title: HTMLInputElement;
  readonly description: HTMLTextAreaElement;
  readonly size: HTMLElement;
  readonly remove: HTMLButtonElement;
}

/** The lines a sub-map's description field shows: an editor design value. */
const DESCRIPTION_ROWS = 2;

/**
 * The map's sub-maps, each with its name and description as fields in the map's required language, its
 * size, „Edytuj”, which shows it, and „Usuń”; then „Dodaj mapę podrzędną”, and that they play in
 * single-player only. A name the map refuses is said beside it and the name stays. It follows the meta
 * document, an undo included.
 */
export function createSubMapList(deps: SubMapListDeps): SubMapList {
  const { model, actions } = deps;
  const own = deps.words.subMaps.list;
  const root = element('div', 'editor-addons__sub-maps');
  const heading = element('h3', 'on-section');
  write(heading, own.heading);
  const note = element('p', 'editor-note');
  write(note, own.note);
  const rows = element('ul', 'editor-addons__entries editor-submaps');
  rows.setAttribute('aria-label', own.listLabel);
  const none = element('li', 'editor-note');
  write(none, own.none);
  const add = button('on-button editor-submaps__add', GLYPH.plus);
  const addLabel = element('span', '');
  write(addLabel, own.add);
  add.append(addLabel);
  const addNote = createNote();
  add.addEventListener('click', () => {
    const refused = actions.addRefusal();
    if (refused === null) actions.add();
    else addNote.say(refused);
  });
  addNote.clearsOnLeaving(root);
  root.append(heading, note, rows, add, addNote.element);
  const held = new Map<SubMapId, Row>();

  const titleOf = (id: SubMapId): string => {
    const { meta } = model;
    const title = meta.subMaps.find((subMap) => subMap.id === id)?.title;
    return shownMapText(title?.[meta.language] ?? Object.values(title ?? {})[0] ?? '');
  };
  /** The description in the map's required language, which the field writes; empty without one. */
  const descriptionOf = (id: SubMapId): string => {
    const { meta } = model;
    return meta.subMaps.find((subMap) => subMap.id === id)?.description?.[meta.language] ?? '';
  };
  const rowOf = (id: SubMapId): Row => {
    const item = element('li', 'editor-submaps__row');
    const title = quietTextField(element('input', 'editor-submaps__title'));
    title.type = 'text';
    title.maxLength = MAX_TITLE_CHARS;
    title.setAttribute('aria-label', own.title);
    setTip(title, own.title);
    const rowNote = createNote();
    title.addEventListener('change', () => {
      const refused = actions.rename(id, title.value);
      if (refused === null) setHidden(rowNote.element, true);
      else rowNote.say(refused);
      writeStored(title, titleOf(id));
    });
    title.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || title.value === titleOf(id)) return;
      event.preventDefault();
      writeStored(title, titleOf(id));
      title.select();
    });
    rowNote.clearsOnLeaving(item);
    const description = element('textarea', 'editor-submaps__description');
    description.rows = DESCRIPTION_ROWS;
    description.maxLength = OFFERED_DESCRIPTION_CHARS;
    description.spellcheck = false;
    description.placeholder = own.descriptionEmpty;
    description.setAttribute('aria-label', own.description);
    setTip(description, own.description);
    description.addEventListener('change', () => {
      actions.describe(id, description.value);
      writeStored(description, descriptionOf(id));
    });
    description.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || description.value === descriptionOf(id)) return;
      event.preventDefault();
      writeStored(description, descriptionOf(id));
      description.select();
    });
    const size = element('span', 'editor-note editor-submaps__size');
    const edit = button('on-button editor-submaps__edit');
    write(edit, own.edit);
    const here = id === deps.shown;
    setTip(edit, here ? own.shown : own.editTip);
    setDisabled(edit, here);
    edit.addEventListener('click', () => {
      if (!here) deps.open(id);
    });
    const remove = button('on-button editor-submaps__remove', GLYPH.bin);
    remove.setAttribute('aria-label', own.remove);
    remove.addEventListener('click', () => actions.remove(id));
    item.append(title, size, edit, remove, rowNote.element, description);
    return { item, title, description, size, remove };
  };

  let shown: unknown = null;
  const show = (): void => {
    const listed = model.meta.subMaps;
    if (listed === shown) return;
    shown = listed;
    for (const id of [...held.keys()]) if (!listed.some((subMap) => subMap.id === id)) held.delete(id);
    // A hostile meta document may list one sub-map twice; it is one row.
    const items = [...new Set(listed.map(({ id }) => id))].map((id) => {
      const row = held.get(id) ?? rowOf(id);
      held.set(id, row);
      const title = titleOf(id);
      showStored(row.title, title);
      showStored(row.description, descriptionOf(id));
      setTip(row.remove, formatMessage(own.removeTip, { title }));
      const terrain = model.subMaps.get(id)?.terrain;
      write(row.size, formatMessage(own.size, { width: terrain?.width ?? 0, height: terrain?.height ?? 0 }));
      return row.item;
    });
    if (items.length === 0) items.push(none);
    // The rows move only when the list changed, so the keyboard stays in a row it renames.
    const same =
      items.length === rows.children.length && items.every((item, at) => rows.children[at] === item);
    if (!same) rows.replaceChildren(...items);
    setHidden(none, items[0] !== none);
  };
  show();
  const stop = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') show();
  });
  return { element: root, dispose: stop };
}
