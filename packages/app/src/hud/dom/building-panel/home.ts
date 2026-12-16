import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setHidden, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { meterFill } from '@open-northland/ui/parts/meter-row';
import { createRoundButton, type RoundButton } from '@open-northland/ui/parts/round-button';
import { createSection } from '@open-northland/ui/parts/section';
import type { BuildingPanelModel, HomeQualityRow } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';

/** Design px of a ware's icon in its well (foundation.css `.on-good-well`). */
const WARE_ICON_PX = 18;

/** Furniture pieces read to a tenth. */
const PIECE_FRACTION_DIGITS = 1;

/** What a ware's line says after its name: the uses its pool holds, whether the holy fire burns, or the
 *  furniture in store, the families the home has room for above its base, and what is left of the piece
 *  each extra family lives on. */
export function wareState(row: HomeQualityRow): string {
  const copy = messages().hud.buildingPanel;
  if (row.holyFireActive !== undefined) return row.holyFireActive ? copy.holyFireOn : copy.holyFireOff;
  if (row.furniture !== undefined) {
    const tag = bcp47Tag();
    const { pieces, extraFamilies, inUse } = row.furniture;
    const values = {
      pieces: pieces.toLocaleString(tag, { maximumFractionDigits: PIECE_FRACTION_DIGITS }),
      count: extraFamilies,
    };
    const store =
      extraFamilies > 0
        ? formatMessage(pluralForm(extraFamilies, copy.furnitureLodges, tag), values)
        : formatMessage(copy.furnitureIdle, values);
    if (inUse.length === 0) return store;
    const left = inUse.map((percent) => formatMessage(copy.furniturePieceLeft, { percent })).join(', ');
    return `${store} · ${formatMessage(copy.furnitureInUse, { left })}`;
  }
  return formatMessage(copy.uses, { count: row.uses ?? 0 });
}

interface WareView {
  readonly item: HTMLLIElement;
  readonly name: HTMLElement;
  readonly state: HTMLElement;
  readonly toggle: RoundButton;
}

/** Household: a finished home's household wares, each with its pool on the rule and what it buys,
 *  and the owner's toggle that allows or forbids the ware in every home. */
export interface HomeSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
}

export function createHomeSection(deps: BuildingPanelDeps): HomeSection {
  const title = createSection();
  const list = element('ul', 'on-manifest');
  const root = element('div', '');
  root.append(title.element, list);
  let shape = '';
  let views: WareView[] = [];
  let shown: BuildingPanelModel | null = null;

  const toggle = (index: number): void => {
    const quality = shown?.homeQuality;
    const row = quality?.rows[index];
    if (quality === undefined || quality === null || row === undefined || quality.control !== true) return;
    deps.building.setHouseholdGoodUse(quality.player, row.effect, !row.allowed);
  };
  const make = (row: HomeQualityRow, index: number): WareView => {
    const item = element(
      'li',
      'on-cargo-row on-cargo-row--ware',
      `<span class="on-good-well">${goodIconMarkup(WARE_ICON_PX)}</span><span class="on-cargo-row__name"></span><small class="on-cargo-row__state"></small>`,
    );
    const frame = item.querySelector('.on-good__frame');
    const name = item.querySelector('.on-cargo-row__name');
    const state = item.querySelector('.on-cargo-row__state');
    if (
      !(frame instanceof HTMLElement) ||
      !(name instanceof HTMLElement) ||
      !(state instanceof HTMLElement)
    ) {
      throw new Error('building panel: ware line');
    }
    deps.icons(frame, row.goodId, WARE_ICON_PX);
    const button = createRoundButton('ledger', () => toggle(index));
    item.append(button.element);
    return { item, name, state, toggle: button };
  };

  return {
    element: root,
    update(model): void {
      shown = model;
      const quality = model.homeQuality;
      setHidden(root, quality === null);
      if (quality === null) return;
      const copy = messages().hud.buildingPanel;
      title.update(copy.home);
      const next = quality.rows.map((row) => row.goodId).join();
      if (next !== shape) {
        shape = next;
        views = quality.rows.map(make);
        list.replaceChildren(...views.map((view) => view.item));
      }
      quality.rows.forEach((row, index) => {
        const view = views[index];
        if (view === undefined) return;
        write(view.name, row.label);
        write(view.state, wareState(row));
        setTip(view.state, row.furniture === undefined ? '' : copy.furnitureTip);
        setStyleVar(view.item, '--fill', meterFill(row.value, row.capacity));
        setTip(view.name, row.label);
        const words = formatMessage(row.allowed ? copy.allowed : copy.forbidden, { good: row.label });
        view.toggle.update({
          face: { glyph: row.allowed ? GLYPH.check : GLYPH.ban },
          label: words,
          tooltip: quality.control === true ? words : quality.control,
          enabled: quality.control === true,
          pressed: row.allowed,
        });
      });
    },
  };
}
