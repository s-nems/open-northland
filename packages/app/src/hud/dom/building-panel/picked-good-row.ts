import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import type { BuildingPanelDeps } from './actions.js';

/** Design px of the good's icon in its well (foundation.css `.on-good-well`). */
const ICON_PX = 18;

/** The good a setting line is about: the one picked on the stock list, or the only one the house keeps. */
export interface PickedGood {
  readonly goodType: number;
  readonly goodId: string | undefined;
  readonly label: string;
}

/** What a setting line reads. */
export interface PickedGoodCopy {
  readonly label: string;
  readonly tooltip: string;
  /** Shown while no good is picked. */
  readonly hint: string;
}

/** A line under a house's stock that sets something for one good: the setting's name, the good and the
 *  control, or the hint to pick a good. */
export interface PickedGoodRow {
  readonly element: HTMLElement;
  update(copy: PickedGoodCopy, good: PickedGood | null): void;
}

export function createPickedGoodRow(
  deps: Pick<BuildingPanelDeps, 'icons'>,
  control: HTMLElement,
): PickedGoodRow {
  const root = element(
    'div',
    'on-ledger on-ledger--ctl on-building-minimum',
    `<span class="on-building-minimum__label"></span><span class="on-good-well">${goodIconMarkup(ICON_PX)}</span><span class="on-building-minimum__good"></span><small class="on-building-minimum__hint"></small>`,
  );
  const label = root.querySelector('.on-building-minimum__label');
  const well = root.querySelector('.on-good-well');
  const frame = root.querySelector('.on-good__frame');
  const name = root.querySelector('.on-building-minimum__good');
  const hint = root.querySelector('.on-building-minimum__hint');
  if (
    !(label instanceof HTMLElement) ||
    !(well instanceof HTMLElement) ||
    !(frame instanceof HTMLElement) ||
    !(name instanceof HTMLElement) ||
    !(hint instanceof HTMLElement)
  ) {
    throw new Error('building panel: picked good row');
  }
  root.append(control);
  let icon = '';

  return {
    element: root,
    update(copy, good): void {
      write(label, copy.label);
      setTip(label, copy.tooltip);
      setHidden(well, good === null);
      setHidden(name, good === null);
      setHidden(control, good === null);
      setHidden(hint, good !== null);
      if (good === null) {
        write(hint, copy.hint);
        return;
      }
      if (good.goodId !== undefined && good.goodId !== icon) {
        icon = good.goodId;
        frame.removeAttribute('style');
        deps.icons(frame, good.goodId, ICON_PX);
      }
      write(name, good.label);
    },
  };
}
