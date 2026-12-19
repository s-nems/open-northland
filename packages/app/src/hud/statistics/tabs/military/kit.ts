import { messages } from '@open-northland/i18n';
import type { components } from '@open-northland/sim';
import { element, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import type { StatisticsNaming } from '../../tab.js';
import type { KitLine, KitRow } from './kit-groups.js';

/** The weapon and armor good a fighter holds, either absent. */
export interface Kit {
  readonly weaponGood: number | undefined;
  readonly armorGood: number | undefined;
}

/** Design px of a kit good's icon. */
export const KIT_ICON_PX = 20;

const kitGoods = (kit: Kit): number[] =>
  [kit.weaponGood, kit.armorGood].filter((good): good is number => good !== undefined);

const goodName = (naming: StatisticsNaming, good: number): string =>
  naming.goodLabel(good) ?? naming.goodIdOf(good) ?? `#${good}`;

/** "Sword · Leather armour": the kit's goods, the person's kind before them for anyone but a soldier, and
 *  a soldier who holds neither unarmed. */
export function kitName(naming: StatisticsNaming, kind: components.PersonKind, kit: Kit): string {
  const copy = messages().hud.statisticsMilitary;
  const goods = kitGoods(kit).map((good) => goodName(naming, good));
  if (kind === 'soldier') return goods.length === 0 ? copy.unarmed : goods.join(' · ');
  return [copy.kinds[kind], ...goods].join(' · ');
}

/** A kit cell: the goods as icons with their names as tooltips, then the row's words cut to the cell.
 *  Patches the cell, so a shown row redraws only what changed. */
export function writeKitCell(naming: StatisticsNaming, cell: HTMLElement, kit: Kit, name: string): void {
  const goods = kitGoods(kit);
  const key = goods.join(',');
  let icons = cell.querySelector<HTMLElement>('.on-stats-kit__icons');
  let words = cell.querySelector<HTMLElement>('.on-stats-kit__name');
  if (icons === null || words === null) {
    icons = element('span', 'on-stats-kit__icons');
    words = element('span', 'on-stats-kit__name');
    cell.replaceChildren(icons, words);
  }
  if (icons.dataset.goods !== key) {
    icons.dataset.goods = key;
    icons.replaceChildren(
      ...goods.map((good) => {
        const holder = element('span', 'on-stats-icon', goodIconMarkup(KIT_ICON_PX));
        const frame = holder.querySelector('.on-good__frame');
        const id = naming.goodIdOf(good);
        if (id !== undefined && frame instanceof HTMLElement) naming.paintGood?.(frame, id, KIT_ICON_PX);
        setTip(holder, goodName(naming, good));
        return holder;
      }),
    );
  }
  icons.hidden = goods.length === 0;
  write(words, name);
  setTip(words, name);
}

/** A folded table line's words: the armour alone under its group ("No armour" for none), a group of one
 *  as its whole kit, a group of more as its weapon with the kind before it for anyone but a soldier. */
export function kitLineName<R extends KitRow>(naming: StatisticsNaming, line: KitLine<R>): string {
  const copy = messages().hud.statisticsMilitary;
  if (line.line === 'member') {
    const armor = line.row.armorGood;
    return armor === undefined ? copy.noArmor : goodName(naming, armor);
  }
  const [only] = line.group.members;
  if (!line.opens && only !== undefined) return kitName(naming, only.kind, only);
  const weapon = line.group.weaponGood;
  const words = weapon === undefined ? copy.noWeapon : goodName(naming, weapon);
  return line.group.kind === 'soldier' ? words : [copy.kinds[line.group.kind], words].join(' · ');
}
