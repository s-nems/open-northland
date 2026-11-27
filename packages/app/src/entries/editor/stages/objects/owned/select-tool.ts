import type { UnitId } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { isOwnedUnit, type OwnedUnit } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { ToolHint } from '../../../shell/mouse-line.js';
import type { ObjectsMap } from '../map.js';
import { ownedOn } from './hit.js';
import type { OwnedProperties } from './properties.js';

/** The keys the mouse line names for „Zaznacz”, as the keyboard prints them. */
const ESC_KEY = 'Esc';
const DELETE_KEY = 'Delete';

export interface SelectToolDeps {
  readonly words: EditorMessages['objects'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units it selects. */
  readonly scope: MapScopeModel;
  readonly map: ObjectsMap;
  readonly properties: OwnedProperties;
  /** Esc or the right button with nothing selected put the tool down. */
  readonly putDown: () => void;
}

/** „Zaznacz” on the map: a click selects the building, person, vehicle or signpost under the pointer. */
export interface SelectTool {
  arm(): void;
  /** Let go of the map without putting the tool down, as leaving the stage does; the selection stays. */
  release(): void;
  /** The stage opened or was left: the selection's ring shows only while it is open with the tool. */
  shown(open: boolean): void;
  /** The unit selected, as the map holds it now; null for none. */
  selected(): OwnedUnit | null;
  /** Select the unit of `id`, or nothing with null. */
  select(id: UnitId | null): void;
  dispose(): void;
}

/**
 * „Zaznacz” for one unit of „Budynki i ludzie” (UI.md "Selection and properties"): a click takes the
 * building, person, vehicle or signpost drawn front-most under the pointer, else the one on the node
 * clicked, and shows its properties with a ring round it on the map; a click on nothing of those lets the
 * selection go. Esc or the right button lets go of the selection, and with nothing selected puts the tool
 * down. The selection follows the unit through every edit and leaves when the map no longer holds it.
 */
export function createSelectTool(deps: SelectToolDeps): SelectTool {
  const { model, scope, map, words } = deps;
  let armed = false;
  let open = false;
  let chosen: UnitId | null = null;
  const unitOf = (id: UnitId | null): OwnedUnit | null => {
    const unit = id === null ? undefined : scope.script.units.find((each) => each.id === id);
    return unit !== undefined && isOwnedUnit(unit) ? unit : null;
  };
  const putDownKey: ToolHint = {
    inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }],
    does: words.mouse.putsDown,
  };
  const deselectKey: ToolHint = {
    inputs: [{ mouse: 'right' }, { joint: '/' }, { key: ESC_KEY }],
    does: words.mouse.deselects,
  };
  const removeKey: ToolHint = { inputs: [{ key: DELETE_KEY }], does: words.mouse.removes };
  const show = (): void => {
    const unit = unitOf(chosen);
    if (unit === null) chosen = null;
    deps.properties.show(unit);
    map.marks.selected(open && unit !== null ? { hx: unit.hx, hy: unit.hy } : null);
    if (armed)
      map.setMouse({
        left: words.mouse.selects,
        keys: unit === null ? [putDownKey] : [deselectKey, removeKey],
      });
  };
  const stop = model.listen((change) => {
    if (change.subMap === scope.subMap && change.kind === 'document' && change.document === 'script') show();
  });
  const arm = (): void => {
    if (armed) return;
    armed = true;
    map.arm({
      drag: null,
      stays: true,
      continuous: true,
      tool: true,
      picked(at, _size, press) {
        const drawn = unitOf(map.unitAt(press.clientX, press.clientY));
        chosen = (drawn ?? ownedOn(scope, map, at.col, at.row))?.id ?? null;
        show();
      },
      cancelled() {
        armed = false;
        if (chosen === null) {
          map.setMouse(null);
          deps.putDown();
          return;
        }
        // Esc lets go of the selection first; the tool stays.
        chosen = null;
        show();
        queueMicrotask(arm);
      },
    });
    show();
  };
  return {
    arm,
    release() {
      if (!armed) return;
      armed = false;
      map.setMouse(null);
      map.release();
    },
    shown(next) {
      open = next;
      show();
    },
    selected: () => unitOf(chosen),
    select(id) {
      chosen = id;
      show();
    },
    dispose() {
      armed = false;
      stop();
      map.marks.selected(null);
    },
  };
}
