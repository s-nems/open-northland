import { PLACED_CONDITION_FULL_PCT, PLACED_CONDITION_MIN_PCT } from '@open-northland/data';
import { setBuildingCondition, sharedBuildingCondition } from '@open-northland/editor/objects';
import type { ScriptDocument } from '@open-northland/map-format';
import { houseFireHealthPct } from '@open-northland/render';
import { systems } from '@open-northland/sim';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { createOptionalNumberField } from '../../../controls/number-field.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { inspectorRow } from '../inspector/parts.js';

export type Building = Extract<ScriptDocument['units'][number], { readonly kind: 'building' }>;

/** The key of the field, which the keyboard finds again once it is drawn anew. */
const CONDITION_KEY = 'unit.condition';
const RANGE = { least: PLACED_CONDITION_MIN_PCT, most: PLACED_CONDITION_FULL_PCT } as const;

export interface BuildingConditionDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'hitpoints'>;
}

/**
 * „Zdrowie (%)” of `buildings` under `caption`: the share of its hit points each starts the game with,
 * empty for „różne” where they differ, which `commit` puts in place for all of them at once; under it the
 * hit points that gives where they share their pool. Null for no building.
 */
export function buildingConditionRow(
  deps: BuildingConditionDeps,
  buildings: readonly Building[],
  caption: string,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument) => void,
): HTMLElement | null {
  const held = sharedBuildingCondition(buildings);
  if (held === null) return null;
  const { options, properties } = deps.words.objects;
  const ids = new Set(buildings.map((building) => building.id));
  const fire = houseFireHealthPct();
  const field = createOptionalNumberField(
    caption,
    formatMessage(options.buildingConditionTip, {
      smoke: fire.smoke,
      flameLeast: fire.flame.least,
      flameMost: fire.flame.most,
    }),
    RANGE,
    formatMessage(options.conditionRefused, RANGE),
    (pct) => {
      // An emptied field of buildings that differ asks nothing.
      if (pct !== null) commit(setBuildingCondition(script(), ids, pct));
    },
  );
  // An edit of the map waits for the field's commit.
  delete field.input.dataset.toolSetting;
  field.input.setAttribute(KEY_ATTRIBUTE, CONDITION_KEY);
  if (held.kind === 'mixed') field.show(null, properties.body.mixed);
  else field.show(held.value, '');
  const pools = new Set(buildings.map((building) => deps.choices.hitpoints(building.house, building.level)));
  const [max] = pools;
  const parts: HTMLElement[] = [field.input, field.note];
  if (held.kind === 'same' && pools.size === 1 && max !== undefined)
    parts.push(
      noteLine(
        formatMessage(properties.conditionHitpoints, {
          hitpoints: systems.conditionHitpoints(max, held.value),
          max,
        }),
      ),
    );
  return inspectorRow(caption, parts);
}
