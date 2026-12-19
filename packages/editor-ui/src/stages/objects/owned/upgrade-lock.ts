import { setBuildingNoUpgrade, sharedBuildingNoUpgrade } from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import { switchRow } from '../../../controls/tool-card/rows.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import type { Building } from './condition.js';

/** The key of the switch, which the keyboard finds again once it is drawn anew. */
const NO_UPGRADE_KEY = 'unit.noUpgrade';

export interface UpgradeLockDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'upgrades'>;
}

/** „Bez rozbudowy” of `buildings`, on where every one of them is held to its tier, which `commit` puts in
 *  place for all of them at once; null unless every one has a higher tier to rise to. */
export function buildingUpgradeLockRow(
  deps: UpgradeLockDeps,
  buildings: readonly Building[],
  script: () => ScriptDocument,
  commit: (next: ScriptDocument) => void,
): HTMLElement | null {
  const held = sharedBuildingNoUpgrade(buildings);
  if (held === null || !buildings.every((building) => deps.choices.upgrades(building))) return null;
  const ids = new Set(buildings.map((building) => building.id));
  const { options } = deps.words.objects;
  const toggle = switchRow(options.noUpgrade, options.noUpgradeTip, NO_UPGRADE_KEY, (on) =>
    commit(setBuildingNoUpgrade(script(), ids, on)),
  );
  toggle.control.update(held.kind === 'same' && held.value, true);
  return toggle.row;
}
