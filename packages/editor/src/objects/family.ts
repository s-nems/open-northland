import {
  type Family,
  MAX_LONG_LIST_ENTRIES,
  type ScriptDocument,
  type UnitId,
} from '@open-northland/data/map-format';

type Unit = ScriptDocument['units'][number];

/** What a person of a trade is to a family: a woman or a man, grown or a baby or a child, and whether
 *  he is a soldier, a hero or a scout, who never weds. */
export interface FamilyRole {
  readonly female: boolean;
  readonly grown: boolean;
  readonly fighter: boolean;
}

/** What the family lines read of the content. */
export interface FamilyRules {
  /** What a person of trade slug `job` is; undefined for a trade the content lacks, whom the game
   *  places nowhere. */
  person(job: string): FamilyRole | undefined;
}

/**
 * Why the game leaves a family line out, or why the editor refuses to write one: a unit it names is no
 * person or one of an unknown trade, the pair is one person, the wife is no woman or the husband no man,
 * a spouse is a baby or a child, or a soldier, a hero or a scout, a spouse is wed already; the child is
 * grown or has a mother already, the mother has no husband or the couple has a child already; or the map
 * holds as many family lines as the format takes.
 */
export type FamilyRefusal =
  | 'notPerson'
  | 'unknownJob'
  | 'self'
  | 'notWoman'
  | 'notMan'
  | 'young'
  | 'fighter'
  | 'married'
  | 'grown'
  | 'hasMother'
  | 'unmarried'
  | 'hasChild'
  | 'full';

/** A family line the game leaves out: its place in the list, the line and why. */
export interface IgnoredLine {
  readonly at: number;
  readonly line: Family;
  readonly refused: FamilyRefusal;
}

/** The families of a script as the game binds them at start. */
export interface FamilyIndex {
  /** Whom person `id` is wed to; null for nobody. */
  spouse(id: UnitId): UnitId | null;
  /** The child of the couple person `id` is wed in; null for none. */
  child(id: UnitId): UnitId | null;
  /** The mother of child `id`; null for none. */
  mother(id: UnitId): UnitId | null;
  /** The lines naming person `id` that the game leaves out, in the list's order. */
  ignored(id: UnitId): readonly IgnoredLine[];
}

/** The units a family line names. */
export const lineUnits = (line: Family): readonly UnitId[] =>
  line.kind === 'marry' ? [line.woman, line.man] : [line.child, line.woman];

/**
 * The family lines of `script` as the game binds them once every unit is placed, in the list's order: a
 * `marry` weds the grown woman it names to the grown man, neither a soldier, a hero nor a scout and
 * neither wed yet, whatever their owners and peoples; a `childOf` gives a baby or a child without a
 * mother to a wed woman whose couple has no child yet, and so to her husband too. A line repeating one
 * the game took changes nothing and is no ignored line. Original behavior: a couple raises one child at
 * a time. Approximation: an unwed mother only takes the child into her home, so the editor reads her
 * line as left out. Its cost is a pass over the units and the lines.
 */
export function familyIndex(script: ScriptDocument, rules: FamilyRules): FamilyIndex {
  const people = new Map<UnitId, Extract<Unit, { kind: 'person' }>>();
  for (const unit of script.units) if (unit.kind === 'person') people.set(unit.id, unit);
  const spouses = new Map<UnitId, UnitId>();
  const children = new Map<UnitId, UnitId>();
  const mothers = new Map<UnitId, UnitId>();
  const ignored = new Map<UnitId, IgnoredLine[]>();
  const roleOf = (id: UnitId): FamilyRole | 'notPerson' | 'unknownJob' => {
    const person = people.get(id);
    if (person === undefined) return 'notPerson';
    return rules.person(person.job) ?? 'unknownJob';
  };
  const marryRefusal = (woman: UnitId, man: UnitId): FamilyRefusal | null => {
    if (woman === man) return 'self';
    const wife = roleOf(woman);
    const husband = roleOf(man);
    if (typeof wife === 'string') return wife;
    if (typeof husband === 'string') return husband;
    if (!wife.female) return 'notWoman';
    if (husband.female) return 'notMan';
    if (!wife.grown || !husband.grown) return 'young';
    if (wife.fighter || husband.fighter) return 'fighter';
    return spouses.has(woman) || spouses.has(man) ? 'married' : null;
  };
  const childRefusal = (child: UnitId, woman: UnitId): FamilyRefusal | null => {
    if (child === woman) return 'self';
    const young = roleOf(child);
    const mother = roleOf(woman);
    if (typeof young === 'string') return young;
    if (typeof mother === 'string') return mother;
    if (young.grown) return 'grown';
    if (mothers.has(child)) return 'hasMother';
    if (!mother.female) return 'notWoman';
    if (!spouses.has(woman)) return 'unmarried';
    return children.has(woman) ? 'hasChild' : null;
  };
  for (const [at, line] of script.families.entries()) {
    if (line.kind === 'marry') {
      if (spouses.get(line.woman) === line.man) continue;
      const refused = marryRefusal(line.woman, line.man);
      if (refused === null) {
        spouses.set(line.woman, line.man).set(line.man, line.woman);
        continue;
      }
      for (const id of lineUnits(line)) ignored.set(id, [...(ignored.get(id) ?? []), { at, line, refused }]);
      continue;
    }
    if (mothers.get(line.child) === line.woman) continue;
    const refused = childRefusal(line.child, line.woman);
    if (refused === null) {
      mothers.set(line.child, line.woman);
      children.set(line.woman, line.child);
      continue;
    }
    for (const id of lineUnits(line)) ignored.set(id, [...(ignored.get(id) ?? []), { at, line, refused }]);
  }
  return {
    spouse: (id) => spouses.get(id) ?? null,
    // Only a wed woman holds a child, so a husband's is his wife's.
    child: (id) => children.get(id) ?? children.get(spouses.get(id) ?? id) ?? null,
    mother: (id) => mothers.get(id) ?? null,
    ignored: (id) => ignored.get(id) ?? [],
  };
}

/** The places in the list of every family line of `script` the game leaves out. */
export function ignoredLines(script: ScriptDocument, rules: FamilyRules): ReadonlySet<number> {
  const index = familyIndex(script, rules);
  return new Set(
    script.families.flatMap((line) => lineUnits(line).flatMap((id) => index.ignored(id).map(({ at }) => at))),
  );
}

/** A family line's edit: the script it makes, or why not, naming the person in the way. */
export type FamilyChange =
  | { readonly script: ScriptDocument }
  | { readonly refused: FamilyRefusal; readonly by?: UnitId };

/** `script` with family lines `families`. */
const withFamilies = (script: ScriptDocument, families: readonly Family[]): ScriptDocument => ({
  ...script,
  families: [...families],
});

/** `script` without the `marry` lines that wed person `id`, the line the game took and its repeats; the
 *  very script where he is wed by none. */
export function unmarry(script: ScriptDocument, id: UnitId, rules: FamilyRules): ScriptDocument {
  const spouse = familyIndex(script, rules).spouse(id);
  if (spouse === null) return script;
  const pair = new Set([id, spouse]);
  return withFamilies(
    script,
    script.families.filter((line) => line.kind !== 'marry' || !(pair.has(line.woman) && pair.has(line.man))),
  );
}

/**
 * `script` with persons `a` and `b` wed, in place of the marriage `a` had, or why the game would not take
 * it. The line goes before the first that gives the woman a child, so the child is the couple's; else
 * last.
 */
export function marry(script: ScriptDocument, a: UnitId, b: UnitId, rules: FamilyRules): FamilyChange {
  if (familyIndex(script, rules).spouse(a) === b) return { script };
  const base = unmarry(script, a, rules);
  const index = familyIndex(base, rules);
  const roleOf = (id: UnitId): FamilyRole | undefined => {
    const unit = base.units.find((each) => each.id === id);
    return unit?.kind === 'person' ? rules.person(unit.job) : undefined;
  };
  const female = roleOf(a)?.female === true;
  const [woman, man] = female ? [a, b] : [b, a];
  const taken = index.spouse(b);
  if (taken !== null && taken !== a) return { refused: 'married', by: taken };
  if (base.families.length >= MAX_LONG_LIST_ENTRIES) return { refused: 'full' };
  const line: Family = { kind: 'marry', woman, man };
  const before = base.families.findIndex((each) => each.kind === 'childOf' && each.woman === woman);
  const at = before === -1 ? base.families.length : before;
  const next = withFamilies(base, [...base.families.slice(0, at), line, ...base.families.slice(at)]);
  const refused = familyIndex(next, rules)
    .ignored(woman)
    .find((each) => each.at === at)?.refused;
  return refused === undefined ? { script: next } : { refused };
}

/**
 * `script` with `child` the child of `parent`'s couple: of the woman, or of the wife of a man, or why the
 * game would not take it. The line goes last, after the marriage it needs.
 */
export function addChild(
  script: ScriptDocument,
  parent: UnitId,
  child: UnitId,
  rules: FamilyRules,
): FamilyChange {
  const index = familyIndex(script, rules);
  const unit = script.units.find((each) => each.id === parent);
  const female = unit?.kind === 'person' && rules.person(unit.job)?.female === true;
  const woman = female ? parent : index.spouse(parent);
  if (woman === null) return { refused: 'unmarried' };
  const mother = index.mother(child);
  if (mother !== null && mother !== woman) return { refused: 'hasMother', by: mother };
  const held = index.child(woman);
  if (held !== null && held !== child) return { refused: 'hasChild', by: held };
  if (held === child) return { script };
  if (script.families.length >= MAX_LONG_LIST_ENTRIES) return { refused: 'full' };
  const at = script.families.length;
  const next = withFamilies(script, [...script.families, { kind: 'childOf', child, woman }]);
  const refused = familyIndex(next, rules)
    .ignored(child)
    .find((each) => each.at === at)?.refused;
  return refused === undefined ? { script: next } : { refused };
}

/** `script` without the lines that make `child` the child of his mother; the very script where none
 *  does. */
export function removeChild(script: ScriptDocument, child: UnitId, rules: FamilyRules): ScriptDocument {
  const mother = familyIndex(script, rules).mother(child);
  if (mother === null) return script;
  return withFamilies(
    script,
    script.families.filter(
      (line) => line.kind !== 'childOf' || line.child !== child || line.woman !== mother,
    ),
  );
}

/** `script` without the lines naming person `id` that the game leaves out; the very script where he has
 *  none. */
export function dropIgnoredFamily(script: ScriptDocument, id: UnitId, rules: FamilyRules): ScriptDocument {
  const gone = new Set(
    familyIndex(script, rules)
      .ignored(id)
      .map((each) => each.at),
  );
  if (gone.size === 0) return script;
  return withFamilies(
    script,
    script.families.filter((_, at) => !gone.has(at)),
  );
}
