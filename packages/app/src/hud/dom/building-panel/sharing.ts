import { formatMessage, messages } from '@open-northland/i18n';
import { element, setHidden, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { createSection } from '@open-northland/ui/parts/section';
import { createSwitch, type Switch } from '@open-northland/ui/parts/switch';
import type { BuildingPanelModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';

interface PartnerView {
  readonly item: HTMLLIElement;
  readonly name: HTMLElement;
  readonly toggle: Switch;
}

/** Shared with: an own storehouse's allies, each with the switch that opens the store to them. */
export interface SharingSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
}

export function createSharingSection(deps: Pick<BuildingPanelDeps, 'building'>): SharingSection {
  const title = createSection();
  const list = element('ul', 'on-manifest');
  const root = element('div', '');
  root.append(title.element, list);
  let shape = '';
  let views: PartnerView[] = [];
  let shown: BuildingPanelModel | null = null;

  const make = (index: number): PartnerView => {
    const item = element(
      'li',
      'on-share-row',
      '<span class="on-share-row__swatch"></span><span class="on-share-row__name"></span>',
    );
    const name = item.querySelector('.on-share-row__name');
    if (!(name instanceof HTMLElement)) throw new Error('building panel: sharing row');
    const toggle = createSwitch('', '', (next) => {
      const sharing = shown?.sharing;
      const partner = sharing?.partners[index];
      if (sharing === undefined || sharing === null || partner === undefined) return;
      deps.building.setStoreSharing(sharing.building, partner.player, next);
    });
    item.append(toggle.element);
    return { item, name, toggle };
  };

  return {
    element: root,
    update(model): void {
      shown = model;
      const sharing = model.sharing;
      setHidden(root, sharing === null);
      if (sharing === null) return;
      const copy = messages().hud.buildingPanel;
      title.update(copy.sharing);
      setTip(title.element, copy.sharingTooltip);
      const next = sharing.partners.map((partner) => partner.player).join();
      if (next !== shape) {
        shape = next;
        views = sharing.partners.map((_partner, index) => make(index));
        list.replaceChildren(...views.map((view) => view.item));
      }
      sharing.partners.forEach((partner, index) => {
        const view = views[index];
        if (view === undefined) return;
        setStyleVar(view.item, '--swatch', partner.colour);
        write(view.name, partner.name);
        const words = formatMessage(partner.shared ? copy.sharingOn : copy.sharingOff, {
          player: partner.name,
        });
        view.toggle.element.setAttribute('aria-label', words);
        setTip(view.toggle.element, words);
        view.toggle.update(partner.shared, true);
      });
    },
  };
}
