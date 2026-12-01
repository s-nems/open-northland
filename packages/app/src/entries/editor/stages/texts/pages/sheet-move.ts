import type { BriefingViewTarget } from '@open-northland/data';
import type { GroupId } from '@open-northland/data/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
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
import type { MoveGroup, MoveShows, SheetObject } from './sheet-rows.js';

type TextsWords = EditorMessages['texts'];
type MoveObject = Extract<SheetObject, { kind: 'move' }>;

const MOVE_KINDS: readonly MoveShows['kind'][] = ['node', 'human', 'vehicle', 'house'];
/** The dropdown's choice of no group. */
const NO_GROUP = 'none';

export interface SheetMoveEvents {
  /** The move takes the game's view to `target` from now on. */
  moveView(target: BriefingViewTarget): void;
  /** Arm the map for the place the move goes to. */
  pickPlace(): void;
  remove(): void;
}

export interface SheetMovePart {
  /** What the panel offers: where the view goes, its place or group, and „Usuń przesunięcie”. */
  readonly controls: HTMLElement;
  /** Show `object`, `pending` while it waits for where it goes, `picking` while the armed map waits
   *  for its place. */
  show(object: MoveObject, pending: boolean, picking: boolean): void;
}

/**
 * The controls of a converted page's move of the game's view, laid out as a map view's are: where it
 * goes (a place, or the people, vehicles or buildings of a group), the place with „Wskaż na mapie” or
 * the group, and „Usuń przesunięcie”.
 */
export function createSheetMove(words: TextsWords, events: SheetMoveEvents): SheetMovePart {
  const own = words.pages.sheet.move;
  const viewWords = words.pages.sheet.view;
  const controls = element('div', 'editor-sheet__viewcontrols editor-sheet__movecontrols');
  const kinds = element('div', 'editor-sheet__group');
  kinds.setAttribute('role', 'group');
  setAttribute(kinds, 'aria-label', own.goesTo);
  const caption = element('span', 'editor-sheet__viewcaption');
  write(caption, own.goesTo);
  let shown: MoveObject | null = null;
  /** The kind of group the move goes to, the people's for a move to a place. */
  const groupKind = (object: MoveObject): MoveGroup =>
    object.shows === null || object.shows.kind === 'node' ? 'human' : object.shows.kind;
  const kindButtons = MOVE_KINDS.map((kind) => {
    const node = button('editor-sheet__tool editor-sheet__tool--wide');
    write(node, own.kinds[kind]);
    node.addEventListener('click', () => {
      const object = shown;
      if (object === null || isDisabled(node)) return;
      if (kind === 'node') {
        events.pickPlace();
        return;
      }
      // A move already to this kind keeps its group; another starts with the scope's first one.
      const [first] = object.groups[kind];
      if (object.shows?.kind !== kind && first !== undefined)
        events.moveView({ kind: 'group', group: kind, id: first.number });
    });
    kinds.append(node);
    return { kind, node };
  });
  const place = element('p', 'editor-sheet__viewplace');
  const placeText = element('span', '');
  const pick = button('on-button', GLYPH.crosshair);
  const pickLabel = element('span', '');
  write(pickLabel, viewWords.pick);
  pick.append(pickLabel);
  setTip(pick, own.pickTip);
  pick.addEventListener('click', () => events.pickPlace());
  place.append(placeText, pick);
  const groups = dropdownControl<GroupId | typeof NO_GROUP>({
    label: own.groups.human,
    className: 'on-res-select',
    entries: [{ id: NO_GROUP, label: viewWords.noGroup }],
    active: NO_GROUP,
    onPick: (id) => {
      const object = shown;
      if (object === null || id === NO_GROUP) return;
      const kind = groupKind(object);
      const chosen = object.groups[kind].find((group) => group.id === id);
      if (chosen !== undefined) events.moveView({ kind: 'group', group: kind, id: chosen.number });
    },
  });
  groups.root.classList.add('on-res-field', 'editor-sheet__viewgroup');
  const groupCaption = element('span', '');
  groups.root.prepend(groupCaption);
  const remove = button('on-button', GLYPH.bin);
  const removeLabel = element('span', '');
  write(removeLabel, own.remove);
  remove.append(removeLabel);
  remove.addEventListener('click', () => events.remove());

  return {
    controls,
    show(object, pending, picking) {
      shown = object;
      const { shows } = object;
      // While the map waits for a click, the place is the choice, and the line says where to click.
      const chosen = picking ? 'node' : (shows?.kind ?? null);
      for (const { kind, node } of kindButtons) {
        setAttribute(node, 'aria-pressed', String(chosen === kind));
        const none = kind !== 'node' && object.groups[kind].length === 0;
        setDisabled(node, none);
        setTip(node, none ? own.noGroups : own.explain[kind]);
      }
      const toGroup = !picking && shows !== null && shows.kind !== 'node';
      place.dataset.waits = String(picking);
      write(
        placeText,
        picking
          ? own.banner
          : shows?.kind === 'node'
            ? formatMessage(viewWords.place, { x: shows.hx, y: shows.hy })
            : '',
      );
      setHidden(pick, picking);
      const kind = groupKind(object);
      write(groupCaption, own.groups[kind]);
      setAttribute(groups.button, 'aria-label', own.groups[kind]);
      groups.setEntries([
        { id: NO_GROUP, label: viewWords.noGroup },
        ...object.groups[kind].map((group) => ({ id: group.id, label: group.name })),
      ]);
      groups.setActive(toGroup ? (shows.group ?? NO_GROUP) : NO_GROUP);
      setChildren(controls, [
        caption,
        kinds,
        ...(toGroup ? [groups.root] : [place]),
        ...(pending ? [] : [remove]),
      ]);
    },
  };
}
