import { messages } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createSection } from '@open-northland/ui/parts/section';
import { createSegmented, type SegmentedOption } from '@open-northland/ui/parts/segmented';
import type { SettlerPanelModel } from '../../details-panel/model/index.js';
import { orderOption } from '../refused-orders.js';
import type { SettlerPanelDeps } from './actions.js';

type Stance = 'attack' | 'defend' | 'ignore';
type Regeneration = 'allowed' | 'forbidden';

/** The three stances the panel offers, as the action ring issues them; flight is the sim's own state. */
const STANCE_MODE: Readonly<Record<Stance, number>> = {
  attack: systems.MILITARY_MODE.ATTACK,
  defend: systems.MILITARY_MODE.DEFEND,
  ignore: systems.MILITARY_MODE.IGNORE,
};
const STANCES: readonly Stance[] = ['attack', 'defend', 'ignore'];

/** The segment a stance lights; null for flight or a unit the sim has not stamped yet. */
export function stanceSegment(mode: number | null): Stance | null {
  return STANCES.find((stance) => STANCE_MODE[stance] === mode) ?? null;
}

/** Military: the stance as a three-way choice and the eat-and-sleep permission as allowed or prohibited. */
export interface MilitarySection {
  readonly element: HTMLElement;
  update(model: SettlerPanelModel): void;
}

export function createMilitarySection(deps: SettlerPanelDeps, entity: () => number): MilitarySection {
  const copy = (): ReturnType<typeof messages>['hud'] => messages().hud;
  const root = element('div', '');
  const title = createSection();
  const row = (segmented: HTMLElement): { element: HTMLElement; label: HTMLElement } => {
    const line = element('div', 'on-ledger on-ledger--ctl', '<span></span>');
    const label = line.firstElementChild;
    if (!(label instanceof HTMLElement)) throw new Error('military: row');
    line.append(segmented);
    return { element: line, label };
  };
  const stance = createSegmented(STANCES, copy().settlerPanel.stance, (key) =>
    deps.actions.setStance(entity(), STANCE_MODE[key]),
  );
  const regeneration = createSegmented<Regeneration>(
    ['allowed', 'forbidden'],
    copy().settlerPanel.regeneration,
    (key) => deps.actions.setRegeneration(entity(), key === 'allowed'),
  );
  const stanceRow = row(stance.element);
  const regenerationRow = row(regeneration.element);
  root.append(title.element, stanceRow.element, regenerationRow.element);
  return {
    element: root,
    update(model): void {
      const military = model.military;
      setHidden(root, military === null);
      if (military === null) return;
      const hud = copy();
      title.update(hud.settlerPanel.military);
      write(stanceRow.label, hud.settlerPanel.stance);
      write(regenerationRow.label, hud.settlerPanel.regeneration);
      const option = (label: string): SegmentedOption => orderOption({ label }, model.ordersRefused);
      stance.update(
        { attack: option(hud.attack), defend: option(hud.defend), ignore: option(hud.ignore) },
        stanceSegment(military.stance),
      );
      regeneration.update(
        {
          allowed: option(hud.settlerPanel.allowed),
          forbidden: option(hud.settlerPanel.forbidden),
        },
        military.regeneration ? 'allowed' : 'forbidden',
      );
    },
  };
}
