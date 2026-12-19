import {
  PLACED_CONDITION_FULL_PCT,
  PLACED_CONDITION_MIN_PCT,
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
} from '@open-northland/data';
import {
  type SharedField,
  setBuildingCondition,
  setBuildingHitpoints,
  sharedBuildingCondition,
  sharedBuildingHitpoints,
} from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import type { ScriptDocument } from '@open-northland/map-format';
import { houseFireHealthPct } from '@open-northland/render';
import { systems } from '@open-northland/sim';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { createOptionalNumberField } from '../../../controls/number-field.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { ownNumberRow } from '../inspector/own-number.js';
import { inspectorRow } from '../inspector/parts.js';

export type Building = Extract<ScriptDocument['units'][number], { readonly kind: 'building' }>;

/** The keys of the fields, which the keyboard finds again once they are drawn anew. */
const KEYS = { condition: 'unit.condition', hitpoints: 'unit.buildingHitpoints' } as const;
const CONDITION_RANGE = { least: PLACED_CONDITION_MIN_PCT, most: PLACED_CONDITION_FULL_PCT } as const;
const HITPOINTS_RANGE = { least: PLACED_HITPOINTS_MIN, most: PLACED_HITPOINTS_MAX } as const;

export interface BuildingConditionDeps {
  readonly words: EditorMessages;
  readonly choices: Pick<PlayerChoices, 'hitpoints'>;
}

/** The captions of the two rows, which name the buildings where other things are selected too. */
export interface BuildingHealthCaptions {
  readonly hitpoints: string;
  readonly condition: string;
}

/**
 * „Punkty życia” and „Zdrowie (%)” of `buildings`: the pool of their own each holds, empty for their
 * type's, and the share of it each starts the game with, each empty for „różne” where they differ, which
 * `commit` puts in place for all of them at once; under the share the hit points it gives where they share
 * their pool. The pool's row stands only where every one of them has a type with hit points. None for no
 * building.
 */
export function buildingHealthRows(
  deps: BuildingConditionDeps,
  buildings: readonly Building[],
  captions: BuildingHealthCaptions,
  script: () => ScriptDocument,
  commit: (next: ScriptDocument, step: 'hitpoints' | 'condition') => void,
): HTMLElement[] {
  const condition = sharedBuildingCondition(buildings);
  const own = sharedBuildingHitpoints(buildings);
  if (condition === null || own === null) return [];
  const ids = new Set(buildings.map((building) => building.id));
  const typePools = buildings.map((building) => deps.choices.hitpoints(building));
  const typed = typePools.every((pool) => pool !== undefined);
  const pools = new Set(buildings.map((building, i) => building.hitpoints ?? typePools[i]));
  const [pool] = pools.size === 1 ? pools : [];
  const rows: HTMLElement[] = [];
  if (typed) {
    const [typePool] = new Set(typePools).size === 1 ? typePools : [];
    rows.push(
      hitpointsRow(deps.words, own, captions.hitpoints, typePool, (value) =>
        commit(setBuildingHitpoints(script(), ids, value), 'hitpoints'),
      ),
    );
  }
  rows.push(
    conditionRow(deps.words, condition, captions.condition, pool, (pct) =>
      commit(setBuildingCondition(script(), ids, pct), 'condition'),
    ),
  );
  return rows;
}

/** „Punkty życia”: the pool held, the type's own as the placeholder where they share one, and „Domyślne”
 *  beside one that holds a value or where they differ, which gives them all their type's again. */
function hitpointsRow(
  words: EditorMessages,
  held: SharedField<number | undefined>,
  caption: string,
  typePool: number | undefined,
  set: (value: number | undefined) => void,
): HTMLElement {
  const { options, properties } = words.objects;
  return ownNumberRow({
    caption,
    tip: options.buildingHitpointsTip,
    bounds: HITPOINTS_RANGE,
    refusal: properties.body.hitpointsRange,
    key: KEYS.hitpoints,
    held,
    fallback: typePool === undefined ? options.buildingHitpointsOfType : String(typePool),
    words: {
      mixed: properties.body.mixed,
      reset: properties.body.reset,
      resetTip: options.buildingHitpointsResetTip,
    },
    editsMap: true,
    set,
  });
}

/** „Zdrowie (%)”: the share held, and under it the hit points that gives of `pool`, their one pool. */
function conditionRow(
  words: EditorMessages,
  held: SharedField<number>,
  caption: string,
  pool: number | undefined,
  set: (pct: number) => void,
): HTMLElement {
  const { options, properties } = words.objects;
  const fire = houseFireHealthPct();
  const field = createOptionalNumberField(
    caption,
    formatMessage(options.buildingConditionTip, {
      smoke: fire.smoke,
      flameLeast: fire.flame.least,
      flameMost: fire.flame.most,
    }),
    CONDITION_RANGE,
    formatMessage(options.conditionRefused, CONDITION_RANGE),
    (pct) => {
      // An emptied field of buildings that differ asks nothing.
      if (pct !== null) set(pct);
    },
  );
  delete field.input.dataset.toolSetting;
  field.input.setAttribute(KEY_ATTRIBUTE, KEYS.condition);
  if (held.kind === 'mixed') field.show(null, properties.body.mixed);
  else field.show(held.value, '');
  const parts: HTMLElement[] = [field.input, field.note];
  if (held.kind === 'same' && pool !== undefined)
    parts.push(
      noteLine(
        formatMessage(properties.conditionHitpoints, {
          hitpoints: systems.conditionHitpoints(pool, held.value),
          max: pool,
        }),
      ),
    );
  return inspectorRow(caption, parts);
}
