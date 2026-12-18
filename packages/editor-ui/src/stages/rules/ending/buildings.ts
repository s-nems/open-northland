import type { Seat } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { type MainBuilding, mainBuildingSeats } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { Unit, UnitId } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setTip } from '@open-northland/ui/parts/dom';
import { createNote } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { GuardedMap } from '../../../marks/rule-marks.js';
import type { MapNames } from '../../../reading/names.js';
import { unitAt } from '../../../rule-lines/map-picks.js';
import { createShowOnMap, placeAround } from '../../../shell/map/show-on-map.js';
import { field, selectControl } from '../form/fields.js';

type Building = Extract<Unit, { readonly kind: 'building' }>;

/** The entry of no building. */
const NONE = '';

export interface MainBuildingRowsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly names: MapNames;
  readonly map: GuardedMap;
  readonly toast: (text: string) => void;
  /** The buildings chosen, which a row changes. */
  readonly buildings: () => readonly MainBuilding[];
  /** Write the ending with `buildings`. */
  readonly choose: (buildings: MainBuilding[]) => void;
}

export interface MainBuildingRows {
  readonly element: HTMLElement;
  show(): void;
}

/**
 * „Główny budynek każdego gracza”: per seat the ending names, the building whose fall loses it, picked
 * from the seat's own buildings and the others chosen, or anywhere on the map, or none.
 */
export function createMainBuildingRows(deps: MainBuildingRowsDeps): MainBuildingRows {
  const { words, model } = deps;
  const own = words.rules.ending.fields;
  const root = element('div', 'editor-rules__ending-buildings');
  const caption = element('p', 'editor-form__label');
  caption.append(own.buildings);
  const rows = element('div', 'editor-recipe__fields');
  root.append(caption, rows);
  let drawnFor = '';
  const shownRows: { readonly show: () => void }[] = [];

  const script = () => model.main.script;
  const buildingsOnMap = (): Building[] =>
    script().units.filter((unit): unit is Building => unit.kind === 'building');
  const chosenFor = (seat: Seat): UnitId | undefined =>
    deps.buildings().find((each) => each.seat === seat)?.unit;
  const nameOf = (unit: Building): string =>
    formatMessage(own.building, {
      house: deps.names.content('houseType', unit.houseType),
      seat: deps.names.seatText(unit.seat),
      x: unit.hx,
      y: unit.hy,
    });
  const set = (seat: Seat, unit: UnitId | null): void => {
    const others = deps.buildings().filter((each) => each.seat !== seat);
    deps.choose(unit === null ? others : [...others, { seat, unit }].sort((a, b) => a.seat - b.seat));
  };

  function rowOf(seat: Seat): HTMLElement {
    const label = deps.names.seatText(seat);
    const select = selectControl<null>({
      key: `ending.building.${seat}`,
      label,
      read: () => chosenFor(seat) ?? NONE,
      choices: () => {
        const chosen = new Set(deps.buildings().map((each) => each.unit));
        const listed = buildingsOnMap().filter((unit) => unit.seat === seat || chosen.has(unit.id));
        return [
          { id: NONE, label: own.noBuilding },
          ...listed.map((unit) => ({ id: unit.id, label: nameOf(unit) })),
        ];
      },
      write: (id) => set(seat, buildingsOnMap().find((unit) => unit.id === id)?.id ?? null),
    });
    const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
    pick.append(own.pick);
    setTip(pick, own.pickTip);
    pick.addEventListener('click', () => {
      const back = () => pick.focus({ preventScroll: true });
      deps.map.arm({
        purpose: formatMessage(own.banner, { seat: label }),
        mouse: own.pickMouse,
        drag: null,
        stays: true,
        picked: (at) => {
          const found = unitAt(script().units, (unit) => unit.kind === 'building', at);
          if (found === null) {
            deps.toast(own.notBuilding);
            return;
          }
          deps.map.release();
          set(seat, found);
          back();
        },
        cancelled: back,
      });
    });
    const shown = createShowOnMap(words.shell);
    const line = element('span', 'editor-recipe__place');
    line.append(select.element, shown.element, pick);
    shownRows.push({
      show() {
        select.show(null, true);
        const unit = buildingsOnMap().find((each) => each.id === chosenFor(seat));
        const around = placeAround(unit === undefined ? [] : [unit]);
        shown.set(around === null ? null : () => deps.map.showPlace(around));
      },
    });
    return field(label, line, null, createNote()).element;
  }

  return {
    element: root,
    show() {
      const seats = mainBuildingSeats(model.editor.kind, script())?.seats ?? [];
      // The seats' names follow the roster, so their rows are made anew when it changes.
      const key = JSON.stringify(seats.map((seat) => [seat, deps.names.seatText(seat)]));
      if (key !== drawnFor) {
        drawnFor = key;
        shownRows.length = 0;
        rows.replaceChildren(...seats.map(rowOf));
      }
      for (const row of shownRows) row.show();
    },
  };
}
