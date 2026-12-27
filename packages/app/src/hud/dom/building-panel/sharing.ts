import { formatMessage, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setClass, setHidden, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { createRoundButton } from '@open-northland/ui/parts/round-button';
import { createSwitch, type Switch } from '@open-northland/ui/parts/switch';
import type { BuildingPanelModel } from '../../details-panel/model/index.js';
import type { BuildingPanelDeps } from './actions.js';

interface PartnerView {
  readonly item: HTMLLIElement;
  readonly name: HTMLElement;
  readonly toggle: Switch;
}

/**
 * Sharing with allies, a rarely used setting kept folded: a small chip on the Storage title, pressed
 * while its list is unfolded and dotted while the storehouse is open to anyone, unfolds the allies with
 * the switch that opens the store to each. The list scrolls in place past a few allies.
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
  let open = false;
  let shape = '';
  let views: PartnerView[] = [];
  let shown: BuildingPanelModel | null = null;

  const paint = (): void => {
    const sharing = shown?.sharing ?? null;
    chip.update(
      sharing === null
        ? null
        : {
            face: { glyph: GLYPH.people },
            label: messages().hud.buildingPanel.sharing,
            tooltip: chipTip(sharing.partners),
            pressed: open,
          },
    );
    setClass(
      chip.element,
      'on-share-chip--shared',
      sharing?.partners.some((partner) => partner.shared) === true,
    );
    setHidden(list, sharing === null || !open);
  };
  const chip = createRoundButton('ledger', () => {
    open = !open;
    paint();
    onFold();
  });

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
    control: chip.element,
    list,
    update(model, fresh): void {
      const wasOpen = open && shown?.sharing !== null;
      shown = model;
      if (fresh) open = false;
      const sharing = model.sharing;
      paint();
      if (wasOpen !== (open && sharing !== null)) onFold();
      if (sharing === null) return;
      const copy = messages().hud.buildingPanel;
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
