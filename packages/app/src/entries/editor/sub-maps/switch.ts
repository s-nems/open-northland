import type { SubMapId } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { currentLocale, mapTextLanguage } from '../../../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import { createPopover, type Popover } from '../shell/popover.js';
import { subMapName } from './name.js';
import './sub-maps.css';

export interface ScopeSwitchDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The sub-map the view shows, null for the main map. */
  readonly shown: SubMapId | null;
  /** Shows the main map or sub-map `subMap` in place of the one shown. */
  readonly choose: (subMap: SubMapId | null) => void;
  /** „Dodaj mapę podrzędną”, the menu's last item. */
  readonly add: () => void;
}

/** The sub-map switch on the top bar (UI.md "Shell"), hidden while the map has no sub-map. */
export interface ScopeSwitch {
  readonly popover: Popover;
  /** How the switch names the main map (null) or sub-map `subMap`. */
  nameOf(subMap: SubMapId | null): string;
  dispose(): void;
}

/**
 * The switch on `anchor`, its menu inside `frame`: the main map, then each sub-map by its name, the one
 * shown marked as the current, then „Dodaj mapę podrzędną”. The button names the map shown; both follow
 * the meta document.
 */
export function createScopeSwitch(
  frame: HTMLElement,
  anchor: HTMLButtonElement,
  deps: ScopeSwitchDeps,
): ScopeSwitch {
  const { words, model } = deps;
  const own = words.subMaps;
  const popover = createPopover(frame, anchor, 'editor-scope__menu', own.menu);
  const list = element('ul', 'editor-scope__items');
  popover.body.append(list);
  setTip(anchor, own.switchTip);
  const label = element('span', 'editor-scope__label');
  anchor.prepend(label);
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
  const show = (): void => {
    const listed = model.meta.subMaps;
    setHidden(anchor, listed.length === 0);
    write(label, nameOf(deps.shown));
    // A hostile meta document may list one sub-map twice; it is one choice.
    const items = [null, ...new Set(listed.map(({ id }) => id))].map((subMap) => {
      const item = element('li', '');
      const choice = button('editor-scope__item');
      write(choice, nameOf(subMap));
      if (subMap === deps.shown) setAttribute(choice, 'aria-current', 'true');
      choice.addEventListener('click', () => {
        popover.close();
        if (subMap !== deps.shown) deps.choose(subMap);
      });
      item.append(choice);
      return item;
    });
    const adding = element('li', '');
    const addChoice = button('editor-scope__item editor-scope__add', GLYPH.plus);
    const addLabel = element('span', '');
    write(addLabel, own.list.add);
    addChoice.append(addLabel);
    addChoice.addEventListener('click', () => {
      popover.close();
      deps.add();
    });
    adding.append(addChoice);
    list.replaceChildren(...items, adding);
  };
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
