import type { MapScopeModel } from '@open-northland/editor/model';
import { type CopiedObjects, seatedOn } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { ToolHint, ToolMouse } from '../../../shell/status/mouse-line.js';

/** The keys the mouse line names for „Zaznacz”, as the keyboard prints them. */
const ESC_KEY = 'Esc';
const DELETE_KEY = 'Delete';
const SHIFT_KEY = 'Shift';
const COPY_KEYS = 'Ctrl + C';
const PASTE_KEYS = 'Ctrl + V';

/** Where „Zaznacz” stands, as its mouse line reads it. */
export interface SelectState {
  /** Why a drop under the pointer is refused, null where none is. */
  readonly refusal: string | null;
  readonly pasting: boolean;
  /** Whether a drag of the selection holds the button. */
  readonly dragging: boolean;
  /** Whether anything is selected. */
  readonly selected: boolean;
  /** Whether the selection is one wall or gate, whose run a double click on it selects. */
  readonly oneWall: () => boolean;
  /** Whether the clipboard holds a copy. */
  readonly copied: boolean;
}

const hint = (inputs: ToolHint['inputs'], does: string): ToolHint => ({ inputs, does });
const back = [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }] as const;

/** What the mouse and the keys of „Zaznacz” do where it stands. */
export function selectMouse(words: EditorMessages['objects'], at: SelectState): ToolMouse {
  const left =
    at.refusal !== null
      ? formatMessage(words.mouse.refused, { reason: at.refusal })
      : at.pasting
        ? words.mouse.pastes
        : at.dragging
          ? words.mouse.movesSelection
          : words.mouse.selects;
  return {
    left,
    // A drag of the selection holds the button, so no click hint applies until its release.
    keys: at.pasting
      ? [hint(back, words.mouse.endsPaste)]
      : at.dragging
        ? []
        : [
            hint([{ key: SHIFT_KEY }, { joint: '+' }, { mouse: 'left' }], words.mouse.adds),
            ...(at.oneWall() ? [hint([{ mouse: 'left' }], words.mouse.selectsRun)] : []),
            ...(at.selected
              ? [
                  hint(back, words.mouse.deselects),
                  hint([{ key: DELETE_KEY }], words.mouse.removes),
                  hint([{ key: COPY_KEYS }], words.mouse.copies),
                ]
              : []),
            ...(at.copied ? [hint([{ key: PASTE_KEYS }], words.mouse.pastes)] : []),
          ],
  };
}

/** What a paste of a copy leaves out on the map shown, as the region's ghost says it before the click:
 *  the units of a seat the map lacks and the owner of such a seat's walls and gates. Counted once per
 *  copy and list of seats, never per move of the pointer. */
export function pasteLacking(
  words: EditorMessages['terrain']['region'],
  scope: MapScopeModel,
): (copied: CopiedObjects) => string[] {
  /** What a paste of each copy leaves out on this map, by the list of seats it was counted for. */
  const lackingSeen = new WeakMap<
    CopiedObjects,
    { readonly seats: MapScopeModel['script']['seats']; readonly seatless: number; readonly unowned: number }
  >();
  return (copied) => {
    const { seats: listed } = scope.script;
    let known = lackingSeen.get(copied);
    if (known?.seats !== listed) {
      const seats = new Set(listed.map((entry) => entry.seat));
      known = {
        seats: listed,
        seatless: copied.units.filter(({ thing }) => !seatedOn(seats, thing.seat)).length,
        unowned: copied.landscape.filter(({ thing }) => thing.owner !== null && !seats.has(thing.owner))
          .length,
      };
      lackingSeen.set(copied, known);
    }
    const { seatless, unowned } = known;
    const tag = bcp47Tag();
    return [
      ...(seatless === 0
        ? []
        : [formatMessage(pluralForm(seatless, words.ghostSeatless, tag), { count: seatless })]),
      ...(unowned === 0
        ? []
        : [formatMessage(pluralForm(unowned, words.ghostUnowned, tag), { count: unowned })]),
    ];
  };
}
