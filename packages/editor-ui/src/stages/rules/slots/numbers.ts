import { namedValues, type SlotLine, type SlotPick, startedSource } from '@open-northland/editor/rules';
import { NUMBER_SOURCE_FIELDS, type NumberSourceKind } from '@open-northland/map-format';
import type { SlotChoice } from '../../../rule-lines/entries.js';
import type { SlotMenuDeps } from './menu.js';

/**
 * What field `field` of `slot` takes beside a typed number: the named values of its counter, then, for
 * a field that may read its number from the map, each kind of number the map gives.
 */
export function numberChoices(
  deps: Pick<SlotMenuDeps, 'words' | 'scope' | 'reading'>,
  slot: SlotLine,
  field: string,
  pick: Extract<SlotPick, { readonly kind: 'number' }>,
): SlotChoice[] {
  const { slots, vocabulary } = deps.words.rules;
  const named = namedValues(slot.line, field, deps.reading.names).map(({ value, label }) => ({
    label,
    detail: String(value),
    section: slots.namedValues,
    value,
  }));
  if (pick.sourced !== true) return named;
  const kinds = Object.keys(NUMBER_SOURCE_FIELDS) as NumberSourceKind[];
  return [
    ...named,
    ...kinds.map((kind) => ({
      label: vocabulary.sources[kind].name,
      section: slots.numberSources,
      value: startedSource(slot, field, kind, deps.scope.script),
    })),
  ];
}
