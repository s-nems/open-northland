import { formatMessage, messages } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import { meterFill } from '@open-northland/ui/parts/meter-row';
import { createSection } from '@open-northland/ui/parts/section';
import type { BuildingPanelModel } from '../../details-panel/model/index.js';
import { createGoodLine, type GoodLine, syncLines } from './good-line.js';

/** Build or Upgrade: progress against the rule and one line per material of its bill, delivered against
 *  needed with what is on its way, in amber when the owner holds none of the rest. */
export interface ConstructionSection {
  readonly element: HTMLElement;
  update(model: BuildingPanelModel): void;
}

export function createConstructionSection(deps: { readonly icons: GoodIconPainter }): ConstructionSection {
  const progress = element('span', 'on-section__count');
  const title = createSection(progress);
  const list = element('ul', 'on-manifest');
  const root = element('div', '');
  root.append(title.element, list);
  const lines = new Map<string, GoodLine>();
  return {
    element: root,
    update(model): void {
      const site = model.construction;
      setHidden(root, site === null);
      if (site === null) return;
      const copy = messages().hud.buildingPanel;
      title.update(
        site.upgradeTo === null
          ? copy.construction
          : formatMessage(copy.upgradeSectionTo, { level: site.upgradeTo }),
      );
      write(progress, `${site.pct}%`);
      const shown = syncLines(
        list,
        lines,
        site.rows.map((row) => `${row.goodType}`),
        () => createGoodLine(deps.icons),
      );
      site.rows.forEach((row, index) => {
        const words = formatMessage(copy.billRow, {
          good: row.label,
          delivered: row.delivered,
          needed: row.needed,
        });
        const notes = [
          ...(row.inbound > 0 ? [formatMessage(copy.billInbound, { count: row.inbound })] : []),
          ...(row.unsourced ? [copy.billUnsourced] : []),
        ];
        const aside = [
          ...(row.inbound > 0 ? [`+${row.inbound}`] : []),
          ...(row.unsourced ? [copy.billUnsourcedMark] : []),
        ];
        shown[index]?.update({
          goodId: row.goodId,
          label: row.label,
          value: `${row.delivered} / ${row.needed}`,
          ...(aside.length > 0 ? { aside: aside.join(' ') } : {}),
          fill: meterFill(row.delivered, row.needed),
          tooltip: [words, ...notes].join(' · '),
          muted: row.delivered >= row.needed,
          ...(row.unsourced ? { tone: 'warning' as const } : {}),
        });
      });
    },
  };
}
