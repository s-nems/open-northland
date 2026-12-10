import type { ScriptDocument } from '@open-northland/map-format';

/** The departments of the Objects stage's catalogue, in the order of their row. */
const DEPARTMENTS = ['nature', 'supplies', 'decor', 'christmas', 'players', 'technical'] as const;
export type ObjectDepartment = (typeof DEPARTMENTS)[number];

/**
 * The sections of each department, in their order: the one classification the catalogue, the eraser,
 * „Zaznaczaj” and „Znajdź na mapie” read. `houses` are the buildings that stand for show, `buildings` a
 * player's. What a section holds is `sections.ts`'s; a themed department is its edit groups' there.
 */
const SECTIONS = {
  nature: ['plants', 'rocks', 'deposits', 'animals', 'fish'],
  supplies: ['goods', 'chests'],
  decor: ['houses', 'ruins', 'wrecks', 'figures', 'dungeons', 'bridges', 'effects', 'ornaments'],
  christmas: ['christmasFigures', 'christmasOrnaments'],
  players: ['buildings', 'people', 'monsters', 'vehicles', 'walls', 'signposts'],
  technical: ['markers', 'gathered'],
} as const satisfies Readonly<Record<ObjectDepartment, readonly string[]>>;
export type ObjectSection = (typeof SECTIONS)[ObjectDepartment][number];

/** A department with its sections. */
export interface ObjectBranch {
  readonly department: ObjectDepartment;
  readonly sections: readonly ObjectSection[];
}

export const OBJECT_TREE: readonly ObjectBranch[] = DEPARTMENTS.map((department) => ({
  department,
  sections: SECTIONS[department],
}));

/** Every section in the tree's order. */
export const OBJECT_SECTIONS: readonly ObjectSection[] = OBJECT_TREE.flatMap(({ sections }) => sections);

const DEPARTMENT_OF = new Map(
  OBJECT_TREE.flatMap(({ department, sections }) =>
    sections.map((section) => [section, department] as const),
  ),
);

/** The department section `section` stands in. */
export function departmentOf(section: ObjectSection): ObjectDepartment {
  const department = DEPARTMENT_OF.get(section);
  if (department === undefined) throw new Error(`objects: section ${section} stands in no department`);
  return department;
}

/** `A | B` where no id names both, else nothing: a filter names a department or a section by one string. */
type Disjoint<A extends string, B extends string> = [Extract<A, B>] extends [never] ? A | B : never;

/** What a tool filters by: everything, one department or one section. */
export type ObjectFilter = 'all' | Disjoint<ObjectDepartment, ObjectSection>;

/** Whether `filter` takes what shows in `section`. */
export const filterTakes = (filter: ObjectFilter, section: ObjectSection): boolean =>
  filter === 'all' || filter === section || filter === departmentOf(section);

/** The department of what an author rarely places by hand, which search ranks after the rest and a
 *  department's first choice passes over. */
const RARELY_PLACED: ObjectDepartment = 'technical';

/** Whether an author rarely places what shows in `section`. */
export const rarelyPlacedIn = (section: ObjectSection): boolean => departmentOf(section) === RARELY_PLACED;

/** The section each kind of unit shows in: animals by herd, a seat's buildings, people, monsters,
 *  vehicles and signposts each in their own. */
const UNIT_SECTION = {
  animal: 'animals',
  building: 'buildings',
  signpost: 'signposts',
  person: 'people',
  monster: 'monsters',
  vehicle: 'vehicles',
} as const satisfies Readonly<Record<ScriptDocument['units'][number]['kind'], ObjectSection>>;

/** The section a unit of kind `kind` shows in, which the eraser, „Zaznaczaj” and „Znajdź na mapie” take it
 *  by. */
export const unitSection = (kind: keyof typeof UNIT_SECTION): ObjectSection => UNIT_SECTION[kind];
