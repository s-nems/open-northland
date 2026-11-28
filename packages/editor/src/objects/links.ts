import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;
type Building = Extract<Unit, { readonly kind: 'building' }>;

/** What a person's link to a building makes of it in the match: his home or his workplace. */
export type LinkRole = 'home' | 'work';

/** What a building of a house record is to the people linked to it: a home of so many families, or a
 *  workplace with its posts, the most people of each trade slug. */
export type LinkedBuilding =
  | { readonly kind: 'home'; readonly families: number }
  | { readonly kind: 'work'; readonly posts: ReadonlyMap<string, number> };

/** What the links read of the content. */
export interface LinkRules {
  /** What a building of house record `house` at `level` is; undefined for a record the content lacks,
   *  which the game places no building of. */
  building(house: string, level: number): LinkedBuilding | undefined;
  /** What a person of trade slug `job` may be linked to: a home when grown and no hero, a workplace
   *  when a grown man of a trade and no hero. */
  person(job: string): { readonly home: boolean; readonly work: boolean };
}

/** Why the game ignores a person's link, or why the editor refuses to make it: the unit named is no
 *  building, its record is unknown, an earlier link of the same role wins, the person may not take that
 *  role, the building is another player's, it has no post of his trade, or it is full. */
export type LinkRefusal =
  | 'notBuilding'
  | 'unknownHouse'
  | 'secondOfRole'
  | 'notHomeable'
  | 'notWorker'
  | 'otherOwner'
  | 'noPost'
  | 'full';

/** One entry of a person's `attachedTo`, as the game reads it: the building, its role and whether the
 *  game takes it. */
export interface PersonLink {
  readonly building: UnitId;
  readonly role: LinkRole | null;
  readonly refused: LinkRefusal | null;
}

/** The links of a script as the game binds them at start. */
export interface LinkIndex {
  /** Each entry of the person's `attachedTo`, in its order. */
  of(person: UnitId): readonly PersonLink[];
  /** The people whose link to `building` the game takes, in units order, with the role. */
  at(building: UnitId): readonly { readonly person: Person; readonly role: LinkRole }[];
  /** The people the building takes in `role` (families for a home, the trade's people for a post). */
  held(building: UnitId, role: LinkRole, job: string): number;
}

/**
 * The links of `script` as the game's world build binds them: each person, in units order, takes the
 * first home and the first other building of his `attachedTo`, routed by the building's kind, and the
 * game refuses what the person may not take, a building of another owner, a workplace without a post of
 * his trade or with every post of it held, and a home whose families are all housed. Each person spawns
 * alone, so a home counts each housed person as a family. A home's furniture families are not counted:
 * the editor reads the base size. Its cost is a pass over the units.
 */
export function linkIndex(script: ScriptDocument, rules: LinkRules): LinkIndex {
  const buildings = new Map<UnitId, Building>();
  for (const unit of script.units) if (unit.kind === 'building') buildings.set(unit.id, unit);
  const ofPerson = new Map<UnitId, PersonLink[]>();
  const atBuilding = new Map<UnitId, { person: Person; role: LinkRole }[]>();
  const counts = new Map<string, number>();
  const countKey = (building: UnitId, role: LinkRole, job: string) =>
    role === 'home' ? `${building}\u0000home` : `${building}\u0000work\u0000${job}`;
  for (const unit of script.units) {
    if (unit.kind !== 'person' || unit.attachedTo === undefined) continue;
    const can = rules.person(unit.job);
    const taken = new Set<LinkRole>();
    const links = unit.attachedTo.map((id): PersonLink => {
      const building = buildings.get(id);
      if (building === undefined) return { building: id, role: null, refused: 'notBuilding' };
      const kind = rules.building(building.house, building.level);
      if (kind === undefined) return { building: id, role: null, refused: 'unknownHouse' };
      const role: LinkRole = kind.kind === 'home' ? 'home' : 'work';
      const refused = refusalOf(unit, building, kind, can, taken.has(role), (key) => counts.get(key) ?? 0);
      if (refused !== null) return { building: id, role, refused };
      taken.add(role);
      const key = countKey(id, role, unit.job);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const held = atBuilding.get(id);
      if (held === undefined) atBuilding.set(id, [{ person: unit, role }]);
      else held.push({ person: unit, role });
      return { building: id, role, refused: null };
    });
    ofPerson.set(unit.id, links);
  }
  return {
    of: (person) => ofPerson.get(person) ?? [],
    at: (building) => atBuilding.get(building) ?? [],
    held: (building, role, job) => counts.get(countKey(building, role, job)) ?? 0,
  };

  function refusalOf(
    person: Person,
    building: Building,
    kind: LinkedBuilding,
    can: ReturnType<LinkRules['person']>,
    second: boolean,
    held: (key: string) => number,
  ): LinkRefusal | null {
    const role: LinkRole = kind.kind === 'home' ? 'home' : 'work';
    if (second) return 'secondOfRole';
    if (role === 'home' ? !can.home : !can.work) return role === 'home' ? 'notHomeable' : 'notWorker';
    if (building.seat !== person.seat) return 'otherOwner';
    if (kind.kind === 'home') return held(countKey(building.id, 'home', '')) >= kind.families ? 'full' : null;
    const posts = kind.posts.get(person.job);
    if (posts === undefined) return 'noPost';
    return held(countKey(building.id, 'work', person.job)) >= posts ? 'full' : null;
  }
}

/** The role building `id` of `script` plays to a person linked to it; null for a unit that is no
 *  building of a known record. */
export function linkRoleOf(script: ScriptDocument, id: UnitId, rules: LinkRules): LinkRole | null {
  const unit = script.units.find((each) => each.id === id);
  if (unit?.kind !== 'building') return null;
  const kind = rules.building(unit.house, unit.level);
  return kind === undefined ? null : kind.kind === 'home' ? 'home' : 'work';
}

/** A link's edit: the script it makes, or why not. */
export type LinkChange =
  | { readonly script: ScriptDocument }
  | { readonly refused: LinkRefusal | 'notPerson' };

/**
 * `script` with the person of id `person` linked to building `building` in the role the building plays,
 * in place of his link of that role, or why the game would ignore it. A building another of his links
 * already holds in that role is no change.
 */
export function linkTo(
  script: ScriptDocument,
  person: UnitId,
  building: UnitId,
  rules: LinkRules,
): LinkChange {
  const at = script.units.findIndex((unit) => unit.id === person);
  const unit = script.units[at];
  if (unit?.kind !== 'person') return { refused: 'notPerson' };
  const role = linkRoleOf(script, building, rules);
  if (role === null) return { refused: linkRoleRefusal(script, building) };
  const index = linkIndex(script, rules);
  const kept = index.of(person).filter((link) => link.role !== role);
  if (
    index.of(person).some((link) => link.role === role && link.building === building && link.refused === null)
  )
    return { script };
  const next: Person = { ...unit, attachedTo: [...kept.map((link) => link.building), building] };
  const trial = { ...script, units: script.units.map((each, i) => (i === at ? next : each)) };
  const refused = linkIndex(trial, rules)
    .of(person)
    .find((link) => link.building === building)?.refused;
  if (refused !== undefined && refused !== null) return { refused };
  // A person earlier in the units than those the building holds would take a place from one of them.
  return isFull(script, building, role, unit.job, index, rules) ? { refused: 'full' } : { script: trial };
}

/** Whether building `id` holds as many people in `role` as it takes: families for a home, the people
 *  of trade `job` for a workplace. A workplace without a post of the trade is left to the link's own
 *  refusal. */
function isFull(
  script: ScriptDocument,
  id: UnitId,
  role: LinkRole,
  job: string,
  index: LinkIndex,
  rules: LinkRules,
): boolean {
  const unit = script.units.find((each) => each.id === id);
  const kind = unit?.kind === 'building' ? rules.building(unit.house, unit.level) : undefined;
  if (kind === undefined) return false;
  const most = kind.kind === 'home' ? kind.families : kind.posts.get(job);
  return most !== undefined && index.held(id, role, role === 'home' ? '' : job) >= most;
}

/** Why `id` is no building a link may name. */
function linkRoleRefusal(script: ScriptDocument, id: UnitId): LinkRefusal {
  return script.units.some((unit) => unit.id === id && unit.kind === 'building')
    ? 'unknownHouse'
    : 'notBuilding';
}

/** `script` without the links of the person of id `person` that `drops` names: by role, or every one
 *  the game ignores with `'ignored'`. Unchanged where he holds none of them. */
export function unlink(
  script: ScriptDocument,
  person: UnitId,
  drops: LinkRole | 'ignored',
  rules: LinkRules,
): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === person);
  const unit = script.units[at];
  if (unit?.kind !== 'person' || unit.attachedTo === undefined) return script;
  const links = linkIndex(script, rules).of(person);
  const kept = links.filter((link) => (drops === 'ignored' ? link.refused === null : link.role !== drops));
  if (kept.length === links.length) return script;
  const { attachedTo: _, ...rest } = unit;
  const next: Person = kept.length === 0 ? rest : { ...rest, attachedTo: kept.map((link) => link.building) };
  return { ...script, units: script.units.map((each, i) => (i === at ? next : each)) };
}

/** The trades building `building` of `script` has a free post of, in the content's order, each with the
 *  posts it has; none for a home or an unknown record. */
export function freePosts(
  script: ScriptDocument,
  building: UnitId,
  rules: LinkRules,
): readonly { readonly job: string; readonly posts: number }[] {
  const unit = script.units.find((each) => each.id === building);
  if (unit?.kind !== 'building') return [];
  const kind = rules.building(unit.house, unit.level);
  if (kind?.kind !== 'work') return [];
  const index = linkIndex(script, rules);
  return [...kind.posts]
    .filter(([job, posts]) => index.held(building, 'work', job) < posts)
    .map(([job, posts]) => ({ job, posts }));
}
