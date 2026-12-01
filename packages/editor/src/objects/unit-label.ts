import type { ScriptDocument, Unit, UnitId } from '@open-northland/data/map-format';
import { storedLabel } from '../rules/script/rules.js';

/**
 * `script` with unit `id` labelled `label`, the author's note of it, trimmed; an empty one leaves the
 * unit unlabelled. Units are told apart by their ids, so two may share a label. The very script where
 * that changes nothing or no unit is `id`. Throws a RangeError for a label longer than a label holds.
 */
export function setUnitLabel(script: ScriptDocument, id: UnitId, label: string): ScriptDocument {
  const name = storedLabel(label.trim());
  const unit = script.units.find((each) => each.id === id);
  if (unit === undefined || unit.label === name) return script;
  const { label: _, ...unlabelled } = unit;
  // Only the optional label changes, so the unit stays of its own kind.
  const next = (name === undefined ? unlabelled : { ...unit, label: name }) as Unit;
  return { ...script, units: script.units.map((each) => (each === unit ? next : each)) };
}
