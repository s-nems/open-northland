import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { currentLocale, formatMessage, mapTextLanguage } from '@open-northland/i18n';
import { MAX_TITLE_CHARS } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { createNote, noteLine } from '../controls/note.js';
import { createPopover, type Popover } from '../controls/popover.js';
import type { EditorMessages } from '../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import type { SubMapActions } from './actions.js';
import { subMapName } from './name.js';
import './sub-maps.css';

export interface MapsMenuDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The sub-map the view shows, null for the main map. */
  readonly shown: SubMapId | null;
  /** Shows the main map or sub-map `subMap` in place of the one shown. */
  readonly choose: (subMap: SubMapId | null) => void;
  readonly actions: Pick<SubMapActions, 'addRefusal' | 'add' | 'rename' | 'remove'>;
}

/** The top bar's menu of the map's maps. */
export interface MapsMenu {
  readonly popover: Popover;
  /** How the menu names the main map (null) or sub-map `subMap`. */
  nameOf(subMap: SubMapId | null): string;
  dispose(): void;
}

/** A sub-map's row, kept while the map lists it, so a redraw takes the keyboard from no control. */
interface Row {
  readonly item: HTMLElement;
  readonly choice: HTMLButtonElement;
  readonly name: HTMLElement;
  readonly size: HTMLElement;
  readonly rename: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
  readonly field: HTMLInputElement;
}

/**
 * The menu on `anchor`, inside `frame`: the main map, then each sub-map by its name and size, the one
 * shown marked as the current; a row shows its map, its pen turns the name into a field in the map's
 * required language and its bin asks to delete it; then „Dodaj mapę podrzędną”. Enter or leaving the field
 * writes the name and Esc leaves it as it was; a name the map refuses is said under the field, which
 * stays. The button names the map shown; both follow the meta document.
 */
export function createMapsMenu(frame: HTMLElement, anchor: HTMLButtonElement, deps: MapsMenuDeps): MapsMenu {
  const { words, model, actions } = deps;
  const own = words.subMaps;
  const said = own.list;
  const popover = createPopover(frame, anchor, 'editor-scope__menu', own.menu);
  setTip(anchor, own.switchTip);
  anchor.innerHTML = GLYPH.map;
  const label = element('span', 'editor-scope__label');
  anchor.append(label);
  anchor.insertAdjacentHTML('beforeend', GLYPH.down);

  const nameOf = (subMap: SubMapId | null): string => {
    if (subMap === null) return own.main;
    const name = subMapName(
      model.meta,
      subMap,
      mapTextLanguage(currentLocale()),
      words.rules.slots.subMapApart,
    );
    return shownMapText(name ?? subMap);
  };
  /** The name in the map's required language, which the field writes. */
  const storedName = (id: SubMapId): string => {
    const { meta } = model;
    const title = meta.subMaps.find((subMap) => subMap.id === id)?.title;
    return shownMapText(title?.[meta.language] ?? Object.values(title ?? {})[0] ?? '');
  };
  const sizeOf = (subMap: SubMapId | null): string => {
    const terrain = (subMap === null ? model.main : model.subMaps.get(subMap))?.terrain;
    return formatMessage(said.size, { width: terrain?.width ?? 0, height: terrain?.height ?? 0 });
  };

  /** A row's button that shows `subMap`, with the parts that say its name and size. */
  const choiceOf = (subMap: SubMapId | null) => {
    const choice = button('editor-scope__item');
    const name = element('span', 'editor-scope__name');
    const size = element('span', 'editor-scope__size');
    choice.append(name, size);
    if (subMap === deps.shown) setAttribute(choice, 'aria-current', 'true');
    choice.addEventListener('click', () => {
      popover.close();
      if (subMap !== deps.shown) deps.choose(subMap);
    });
    return { choice, name, size };
  };

  const mainChoice = choiceOf(null);
  const mainRow = element('li', 'editor-scope__row');
  mainRow.append(mainChoice.choice);
  const main = element('ul', 'editor-scope__items');
  main.append(mainRow);
  const heading = element('h3', 'on-section editor-scope__heading');
  write(heading, said.heading);
  const subs = element('ul', 'editor-scope__items');
  subs.setAttribute('aria-label', said.heading);
  const none = noteLine(said.none);
  const add = button('on-button editor-scope__add', GLYPH.plus);
  const addLabel = element('span', '');
  write(addLabel, said.add);
  add.append(addLabel);
  const addNote = createNote();
  add.addEventListener('click', () => {
    const refused = actions.addRefusal();
    if (refused !== null) {
      addNote.say(refused);
      return;
    }
    popover.close();
    actions.add();
  });
  addNote.clearsOnLeaving(popover.body);
  popover.body.append(main, heading, subs, none, add, addNote.element, noteLine(said.note));

  const held = new Map<SubMapId, Row>();
  const rowOf = (id: SubMapId): Row => {
    const item = element('li', 'editor-scope__row');
    const { choice, name, size } = choiceOf(id);
    const rename = button('editor-scope__action editor-scope__rename', GLYPH.pen);
    rename.setAttribute('aria-label', said.rename);
    setTip(rename, said.rename);
    const remove = button('editor-scope__action editor-scope__remove', GLYPH.bin);
    remove.setAttribute('aria-label', said.remove);
    remove.addEventListener('click', () => {
      popover.close();
      actions.remove(id);
    });
    const field = quietTextField(element('input', 'editor-textfield editor-scope__field'));
    field.type = 'text';
    field.maxLength = MAX_TITLE_CHARS;
    field.setAttribute('aria-label', said.title);
    const note = createNote();
    const shown = [choice, rename, remove];
    /** Shows the name as a field, the keyboard in it, or as the row's choice again. A control hides only
     *  once the keyboard left it, so the focus never falls out of the menu. */
    let renaming = false;
    const edit = (editing: boolean): void => {
      renaming = editing;
      if (editing) {
        setHidden(field, false);
        field.focus();
        field.select();
      }
      for (const control of shown) setHidden(control, editing);
      if (!editing) {
        if (document.activeElement === field) rename.focus();
        setHidden(field, true);
        setHidden(note.element, true);
      }
      popover.place();
    };
    /** Writes the typed name; whether the map took it, so the field closed. */
    const commit = (): boolean => {
      const refused = field.value === storedName(id) ? null : actions.rename(id, field.value);
      if (refused !== null) {
        note.say(refused);
        popover.place();
        return false;
      }
      edit(false);
      return true;
    };
    setHidden(field, true);
    rename.addEventListener('click', () => {
      field.value = storedName(id);
      edit(true);
    });
    field.addEventListener('focusout', () => {
      if (renaming) commit();
    });
    field.addEventListener('keydown', (event) => {
      // An input method's Enter takes its candidate and its Esc drops it, not the name.
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      } else if (event.key === 'Escape') {
        // The key ends the renaming alone; the menu stays open.
        event.preventDefault();
        edit(false);
      }
    });
    item.append(choice, rename, remove, field, note.element);
    return { item, choice, name, size, rename, remove, field };
  };

  function show(): void {
    write(label, nameOf(deps.shown));
    write(mainChoice.name, nameOf(null));
    write(mainChoice.size, sizeOf(null));
    // A hostile meta document may list one sub-map twice; it is one row.
    const ids = [...new Set(model.meta.subMaps.map(({ id }) => id))];
    for (const [id, row] of held) {
      if (ids.includes(id)) continue;
      // A row that goes would take the keyboard out of the menu, which closes once the focus leaves it.
      if (row.item.contains(document.activeElement)) popover.body.focus();
      held.delete(id);
    }
    const items = ids.map((id) => {
      const row = held.get(id) ?? rowOf(id);
      held.set(id, row);
      const title = nameOf(id);
      write(row.name, title);
      write(row.size, sizeOf(id));
      setTip(row.remove, formatMessage(said.removeTip, { title }));
      return row.item;
    });
    // The rows move only when the list changed, so the keyboard stays in a row.
    const same =
      items.length === subs.children.length && items.every((item, at) => subs.children[at] === item);
    if (!same) subs.replaceChildren(...items);
    setHidden(subs, ids.length === 0);
    setHidden(none, ids.length > 0);
    popover.place();
  }
  show();
  const stop = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') show();
  });
  return {
    popover,
    nameOf,
    dispose() {
      stop();
      popover.dispose();
    },
  };
}
