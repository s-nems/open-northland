import { type RecipeEdit, type Referent, replaceReferents } from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  RESULT_FIELDS,
  type Rule,
  type TextId,
} from '@open-northland/map-format';
import { foldedRepeat } from '../../script/index.js';
import type { Stub } from './stub.js';

export type JsonOp = Readonly<Record<string, unknown>>;

/** The kinds of part a recipe writes, by the word its $names take. */
type PartWord =
  | 'folder'
  | 'point'
  | 'area'
  | 'square'
  | 'route'
  | 'group'
  | 'tribute'
  | 'text'
  | 'button'
  | 'page'
  | 'rule';

/** The plain ops that write what `edit` writes over `stub`, each new part named `<prefix>_<word><n>`. */
export function opsOf(edit: RecipeEdit, stub: Stub, prefix: string): JsonOp[] {
  const { script, texts, briefing } = documentsOf(edit, stub);
  const names = new Map(stub.names);
  const counts = new Map<PartWord, number>();
  const name = (id: string, word: PartWord): string => {
    const n = (counts.get(word) ?? 0) + 1;
    counts.set(word, n);
    const made = `${prefix}_${word}${n}`;
    names.set(id, made);
    return made;
  };
  const ops: JsonOp[] = [];
  const before = new Set(stub.script.folders.map((folder) => folder.id));
  const folder = script.folders.find((each) => !before.has(each.id));
  if (folder !== undefined) {
    const as = name(folder.id, 'folder');
    ops.push({
      op: 'create',
      type: 'folder',
      as,
      value: folder.label === undefined ? {} : { label: folder.label },
    });
  }
  for (const place of added(stub.script.places, script.places)) {
    const value = {
      ...(place.kind === 'route'
        ? { nodes: place.nodes.map(({ hx, hy }) => `${hx},${hy}`) }
        : { node: `${place.hx},${place.hy}` }),
      ...('range' in place ? { range: place.range } : {}),
      ...(place.label === undefined ? {} : { label: place.label }),
    };
    ops.push({ op: 'create', type: place.kind, as: name(place.id, place.kind), value });
  }
  for (const group of added(stub.script.groups, script.groups)) {
    const value = { kind: group.kind, ...(group.label === undefined ? {} : { label: group.label }) };
    ops.push({ op: 'create', type: 'group', as: name(group.id, 'group'), value });
  }
  for (const tribute of added(stub.script.tributes, script.tributes)) {
    const value = tribute.label === undefined ? {} : { label: tribute.label };
    ops.push({ op: 'create', type: 'tribute', as: name(tribute.id, 'tribute'), value });
  }
  for (const [id, words] of Object.entries(texts.texts)) {
    if (stub.texts.texts[id as TextId] !== undefined || words === undefined) continue;
    ops.push({ op: 'create', type: 'text', as: name(id, 'text'), value: words });
  }
  for (const button of added(stub.script.buttons ?? [], script.buttons ?? [])) {
    const { id, text, hint, ...rest } = button;
    const value = {
      ...rest,
      text: names.get(text) ?? text,
      ...(hint === undefined ? {} : { hint: names.get(hint) ?? hint }),
    };
    ops.push({ op: 'create', type: 'button', as: name(id, 'button'), value });
  }
  const swap = (referent: Referent): Referent | undefined =>
    typeof referent === 'string' ? names.get(referent) : undefined;
  for (const page of added(stub.briefing.pages, briefing.pages)) {
    const as = name(page.id, 'page');
    const layout = 'layout' in page ? page.layout.map((block) => named(block, names)) : [];
    ops.push({ op: 'create', type: 'page', as, value: { label: page.label, layout } });
  }
  for (const unit of script.units) {
    const was = stub.script.units.find((each) => each.id === unit.id);
    const group = 'group' in unit ? unit.group : undefined;
    const had = was !== undefined && 'group' in was ? was.group : undefined;
    if (group !== undefined && group !== had)
      ops.push({ op: 'patch', type: 'unit', id: unit.id, value: { group: names.get(group) ?? group } });
  }
  const rules = new Map(
    script.folders.flatMap((each) => each.rules.map((rule) => [rule.id, each.id] as const)),
  );
  const created = edit.rules.map((id) => [id, name(id, 'rule')] as const);
  for (const [id, as] of created) {
    const rule = script.folders.flatMap((each) => each.rules).find((each) => each.id === id);
    const home = rules.get(id);
    if (rule === undefined || home === undefined)
      throw new Error(`apply_edits: the recipe wrote no rule ${id}`);
    ops.push({ op: 'create', type: 'rule', as, value: ruleValue(rule, names.get(home) ?? home, swap) });
  }
  return ops;
}

/** The documents `edit` leaves, each checked to add parts only, as the ops above write them. */
function documentsOf(edit: RecipeEdit, stub: Stub) {
  let script = stub.script;
  let briefing = stub.briefing;
  let texts = stub.texts;
  for (const swap of edit.edit.swaps) {
    if (swap.document === 'script') script = swap.next;
    else if (swap.document === 'briefing') briefing = swap.next;
    else if (swap.document === 'textRecords') {
      const records = { ...texts.texts };
      for (const [id, change] of swap.records) {
        if (change.before !== undefined || change.after === undefined)
          throw new Error(`apply_edits: a recipe rewrote text ${id}, which its ops do not write`);
        records[id] = change.after;
      }
      texts = { ...texts, texts: records };
    } else throw new Error(`apply_edits: a recipe wrote the ${swap.document} document`);
  }
  return { script, texts, briefing };
}

/** The rows `next` adds to `base`, which it keeps in front as they were. */
function added<Row extends { readonly id: string }>(base: readonly Row[], next: readonly Row[]): Row[] {
  if (base.some((row, at) => next[at] !== row)) throw new Error('apply_edits: a recipe rewrote a stored row');
  return next.slice(base.length);
}

/** `block` with each text it names by its $name. */
function named(block: Readonly<Record<string, unknown>>, names: ReadonlyMap<string, string>): JsonOp {
  return Object.fromEntries(
    Object.entries(block).map(([key, value]) => [
      key,
      typeof value === 'string' ? (names.get(value) ?? value) : value,
    ]),
  );
}

/** A rule create's value for `rule`, its folder `folder` and each id of its lines by `swap`. */
function ruleValue(rule: Rule, folder: string, swap: (referent: Referent) => Referent | undefined): JsonOp {
  const { repeat, conditions } = foldedRepeat(rule);
  const goal = rule.objective === undefined ? undefined : swap(rule.objective);
  return {
    ...(rule.label === undefined ? {} : { label: rule.label }),
    folder,
    active: rule.active === true,
    visible: rule.visible === true,
    ...(rule.objective === undefined ? {} : { objective: goal ?? rule.objective }),
    ...(rule.skip === true ? { skip: true } : {}),
    ...(rule.require === 'all' ? {} : { require: rule.require }),
    ...(repeat === false ? {} : { repeat }),
    conditions: conditions.map((line: ConditionLine) => replaceReferents(line, GOAL_FIELDS[line.kind], swap)),
    actions: rule.actions.map((line: ActionLine) => replaceReferents(line, RESULT_FIELDS[line.kind], swap)),
  };
}
