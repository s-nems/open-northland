import { type BuildingFlag, setBuildingFlag, sharedBuildingFlag } from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import { switchRow } from '../../../controls/tool-card/rows.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import type { Building } from './condition.js';

export interface BuildingSwitchDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'upgrades' | 'unlimitedStock'>;
}

/** „Bez rozbudowy” and „Bez limitu pojemności” of `buildings`, each offered where every one of them can
 *  take it, on where every one has it, and put in place by `commit` for all of them at once. */
export function buildingSwitchRows(
  deps: BuildingSwitchDeps,
  buildings: readonly Building[],
  script: () => ScriptDocument,
  commit: (next: ScriptDocument, flag: BuildingFlag) => void,
): HTMLElement[] {
  const { options } = deps.words.objects;
  const row = (flag: BuildingFlag, label: string, tip: string, offered: (building: Building) => boolean) => {
    const shared = sharedBuildingFlag(buildings, flag);
    if (shared === null || !buildings.every(offered)) return [];
    const ids = new Set(buildings.map((building) => building.id));
    // The key lets the keyboard find the switch again once it is drawn anew.
    const toggle = switchRow(label, tip, `unit.${flag}`, (on) =>
      commit(setBuildingFlag(script(), ids, flag, on), flag),
    );
    toggle.control.update(shared.kind === 'same' && shared.value, true);
    return [toggle.row];
  };
  return [
    ...row('noUpgrade', options.noUpgrade, options.noUpgradeTip, (building) =>
      deps.choices.upgrades(building),
    ),
    ...row('noStockLimit', options.noStockLimit, options.noStockLimitTip, (building) =>
      deps.choices.unlimitedStock(building),
    ),
  ];
}
