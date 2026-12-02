import type { GroupId, PageView } from '@open-northland/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { FIGURE_CARD_FILL } from '../../../../../hud/dom/mission-book/user-icons.js';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setChildren,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { cssColour } from '../../../../shell/seat-ink.js';
import type { ViewShows } from './map-rows.js';
import type { SheetObject } from './rows.js';

type TextsWords = EditorMessages['texts'];
type ViewObject = Extract<SheetObject, { kind: 'view' }>;
type ViewKind = ViewShows['kind'];

const VIEW_KINDS: readonly ViewKind[] = ['node', 'person', 'portrait'];
/** The dropdown's choice of no group. */
const NO_GROUP = 'none';

export interface SheetViewEvents {
  /** The view shows `shows` from now on. */
  view(shows: PageView): void;
  /** Arm the map for the place the view shows. */
  pickPlace(): void;
  remove(): void;
}

export interface SheetViewPart {
  /** The view as the book draws it on the page. */
  readonly lens: HTMLElement;
  /** What the panel under it offers: what it shows, its place or group, and „Usuń widok”. */
  readonly controls: HTMLElement;
  /** Show `object`, `pending` while it waits for what it shows, `picking` while the armed map waits
   *  for its place. */
  show(object: ViewObject, pending: boolean, picking: boolean): void;
}

/** The book's view of `object` in `host`: a lens the size the book draws it in its mat, dark where
 *  the game shows the world live or on a figure card's fill, with what it shows written on it. */
export function drawLens(host: HTMLElement, object: ViewObject): void {
  const { box } = object;
  host.className = 'editor-sheet__view';
  host.dataset.card = String(box.card);
  const mat = element('span', `on-book__view${box.card ? ' on-book__view--card' : ''}`);
  const lens = element('span', 'on-book__lens editor-sheet__lens', box.card ? GLYPH.people : GLYPH.map);
  lens.style.width = `${box.w}px`;
  lens.style.height = `${box.h}px`;
  if (box.card) lens.style.background = cssColour(FIGURE_CARD_FILL);
  const label = element('span', 'editor-sheet__lensname editor-maptext');
  write(label, object.label);
  mat.append(lens);
  if (box.card) host.replaceChildren(mat, label);
  else {
    mat.append(label);
    host.replaceChildren(mat);
  }
}

/**
 * A map view of the sheet: drawn as the book draws it, and under it, while it holds the keyboard, what it
 * shows (the map round a place, round a person of a group or that person alone), the place with „Wskaż
 * na mapie” or the people group, and „Usuń widok”.
 */
export function createSheetView(words: TextsWords, events: SheetViewEvents): SheetViewPart {
  const own = words.pages.sheet.view;
  const lens = element('div', 'editor-sheet__view');
  const controls = element('div', 'editor-sheet__viewcontrols');
  const kinds = element('div', 'editor-sheet__group');
  kinds.setAttribute('role', 'group');
  setAttribute(kinds, 'aria-label', own.shows);
  const caption = element('span', 'editor-sheet__viewcaption');
  write(caption, own.shows);
  let shown: ViewObject | null = null;
  /** The group the view shows, or the first one the scope has for a view that shows none yet. */
  const groupFor = (object: ViewObject): GroupId | null => {
    const held = object.shows !== null && object.shows.kind !== 'node' ? object.shows.group : null;
    return held ?? object.groups[0]?.id ?? null;
  };
  const kindButtons = VIEW_KINDS.map((kind) => {
    const node = button('editor-sheet__tool editor-sheet__tool--wide');
    write(node, own.kinds[kind]);
    node.addEventListener('click', () => {
      const object = shown;
      if (object === null || isDisabled(node)) return;
      if (kind === 'node') {
        events.pickPlace();
        return;
      }
      const group = groupFor(object);
      if (group !== null) events.view({ kind, group });
    });
    kinds.append(node);
    return { kind, node };
  });
  const place = element('p', 'editor-sheet__viewplace');
  const placeText = element('span', '');
  const pick = button('on-button', GLYPH.crosshair);
  const pickLabel = element('span', '');
  write(pickLabel, own.pick);
  pick.append(pickLabel);
  setTip(pick, own.pickTip);
  pick.addEventListener('click', () => events.pickPlace());
  place.append(placeText, pick);
  const groups = dropdownControl<GroupId | typeof NO_GROUP>({
    label: own.group,
    className: 'on-res-select',
    entries: [{ id: NO_GROUP, label: own.noGroup }],
    active: NO_GROUP,
    onPick: (id) => {
      const object = shown;
      if (object === null || id === NO_GROUP) return;
      const kind = object.shows?.kind === 'portrait' ? 'portrait' : 'person';
      events.view({ kind, group: id });
    },
  });
  groups.root.classList.add('on-res-field', 'editor-sheet__viewgroup');
  const groupCaption = element('span', '');
  write(groupCaption, own.group);
  groups.root.prepend(groupCaption);
  const noGroups = element('p', 'editor-sheet__hint');
  write(noGroups, own.noGroups);
  const remove = button('on-button', GLYPH.bin);
  const removeLabel = element('span', '');
  write(removeLabel, own.remove);
  remove.append(removeLabel);
  remove.addEventListener('click', () => events.remove());
  controls.append(caption, kinds, place, groups.root, noGroups);

  return {
    lens,
    controls,
    show(object, pending, picking) {
      shown = object;
      drawLens(lens, object);
      const { shows } = object;
      const none = object.groups.length === 0;
      // While the map waits for a click, the place is the choice, and the line says where to click.
      const chosen = picking ? 'node' : (shows?.kind ?? null);
      for (const { kind, node } of kindButtons) {
        setAttribute(node, 'aria-pressed', String(chosen === kind));
        setDisabled(node, kind !== 'node' && none);
        setTip(node, kind !== 'node' && none ? own.noGroups : own.explain[kind]);
      }
      setHidden(place, chosen !== 'node' && !pending);
      place.dataset.waits = String(picking);
      write(
        placeText,
        picking
          ? own.banner
          : shows?.kind === 'node'
            ? formatMessage(own.place, { x: shows.hx, y: shows.hy })
            : '',
      );
      setHidden(pick, picking);
      setHidden(groups.root, chosen === 'node' || none);
      groups.setEntries([
        { id: NO_GROUP, label: own.noGroup },
        ...object.groups.map((group) => ({ id: group.id, label: group.name })),
      ]);
      groups.setActive(shows !== null && shows.kind !== 'node' ? (shows.group ?? NO_GROUP) : NO_GROUP);
      setHidden(noGroups, !none || shows?.kind === 'node');
      setChildren(controls, [caption, kinds, place, groups.root, noGroups, ...(pending ? [] : [remove])]);
    },
  };
}
