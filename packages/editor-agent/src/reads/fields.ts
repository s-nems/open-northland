import type { ActionLine, ConditionLine, Rule } from '@open-northland/map-format';
import { refusalLine } from '../call/index.js';
import { foldedRepeat, type RuleReading } from '../script/index.js';
import { nearestWords } from '../words/index.js';
import { KIND_FIELDS, lineMatches, type Where } from './rule-filters.js';
import { valueText } from './similar.js';

/** Every `fields` name a field of the kinds asked, or of any line kind without them; else the refusals. */
export function fieldRefusals(kinds: readonly string[] | undefined, fields: readonly string[] | undefined) {
  const listed = (kinds ?? []).filter((kind) => KIND_FIELDS.has(kind));
  const of = listed.length === 0 ? [...KIND_FIELDS.keys()] : listed;
  const known = new Set(of.flatMap((kind) => KIND_FIELDS.get(kind)?.map((field) => field.name) ?? []));
  return (fields ?? []).flatMap((name) => {
    if (known.has(name)) return [];
    const near = nearestWords(name, known).join(', ');
    const whose = listed.length === 0 ? 'any line kind' : listed.join(' or ');
    return [refusalLine('unknownField', `fields "${name}" is no field of ${whose}. Nearest: ${near}.`)];
  });
}

/**
 * `actions[2] spawnPerson point p7, seat 1; actions[5] ...`: the values of `fields` in each line of `rule`
 * that holds one of them and is of `kinds` and holds what `where` asks, each line by its index in the
 * JSON read_script detail "full" prints (the pacing condition folded into repeat).
 */
export function fieldsText(
  rule: Rule,
  fields: readonly string[],
  kinds: ReadonlySet<string> | null,
  where: Where | null,
  reading: RuleReading,
): string {
  const lists: readonly (readonly ['conditions' | 'actions', readonly (ConditionLine | ActionLine)[]])[] = [
    ['conditions', foldedRepeat(rule).conditions],
    ['actions', rule.actions],
  ];
  const rows = lists.flatMap(([list, lines]) =>
    lines.flatMap((line, index) => {
      if (!lineMatches(line, kinds, where)) return [];
      const held: Readonly<Record<string, unknown>> = line;
      const known = KIND_FIELDS.get(line.kind) ?? [];
      const values = fields.flatMap((name) => {
        const field = known.find((each) => each.name === name);
        return field === undefined ? [] : [`${name} ${valueText(held[name], field, reading)}`];
      });
      return values.length === 0 ? [] : [`${list}[${index}] ${line.kind} ${values.join(', ')}`];
    }),
  );
  return rows.length === 0 ? `no line holds ${fields.join(' or ')}` : rows.join('; ');
}
