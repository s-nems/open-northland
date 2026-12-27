import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { createSwitch, type Switch } from '@open-northland/ui/parts/switch';
import type { BuildingPanelModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';
import { ownOffers } from './offers.js';
import { createTitleFold } from './title-fold.js';

interface PartnerView {
  readonly item: HTMLLIElement;
  readonly name: HTMLElement;
  readonly toggle: Switch;
}

/**
 * Sharing with allies, a rarely used setting kept folded: the chip on the Storage title, dotted while the
 * storehouse is open to anyone and refused while it carries trade offers, unfolds the allies with the
 * switch that opens the store to each. The list scrolls in place past a few allies.
 */
export interface SharingFold {
  /** The chip, for the Storage title's right end. */
  readonly control: HTMLElement;
  /** The folded list, for under the title. */
  readonly list: HTMLElement;
  /** `fresh` is another house: the list folds again. */
  update(model: BuildingPanelModel, fresh: boolean): void;
}

export function createSharingFold(
  deps: Pick<BuildingPanelDeps, 'building'>,
  /** The list unfolded or folded, so the panel's height changed. */
  onFold: () => void,
): SharingFold {
  const list = element('ul', 'on-share-list');
  let shape = '';
  let views: PartnerView[] = [];
  let shown: BuildingPanelModel | null = null;

  const fold = createTitleFold(list, onFold);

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
    control: fold.control,
    list,
    update(model, fresh): void {
      shown = model;
      const sharing = model.sharing;
      const copy = messages().hud.buildingPanel;
      const refused = ownOffers(model).length > 0;
      fold.update(
        sharing === null
          ? null
          : {
              glyph: GLYPH.people,
              label: copy.sharing,
              tooltip: refused ? `${copy.sharing}\n${copy.sharingRefused}` : chipTip(sharing.partners),
              marked: sharing.partners.some((partner) => partner.shared),
              refused,
            },
        fresh,
      );
      if (sharing === null) return;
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
        setTip(view.toggle.element, model.ordersRefused ?? words);
        view.toggle.update(partner.shared, model.ordersRefused === undefined);
      });
    },
  };
}

/** The chip's tip: its name, what sharing does, and the allies the storehouse is open to, if any. */
function chipTip(partners: readonly { readonly name: string; readonly shared: boolean }[]): string {
  const copy = messages().hud.buildingPanel;
  const open = partners.filter((partner) => partner.shared).map((partner) => partner.name);
  const lines = [copy.sharing, copy.sharingTooltip];
  if (open.length > 0) lines.push(formatMessage(copy.sharingWith, { players: open.join(', ') }));
  return lines.join('\n');
}
