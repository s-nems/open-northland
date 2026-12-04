/** The parts of the catalogue, each named after the field value type that points into it. */
export const CATALOGUE_SECTIONS = [
  'conditions',
  'actions',
  'plan',
  'recipes',
  'tribe',
  'job',
  'vehicleType',
  'good',
  'houseType',
  'house',
  'sound',
  'chestType',
  'traits',
  'concepts',
  'entities',
] as const;
export type CatalogueSection = (typeof CATALOGUE_SECTIONS)[number];

const SECTIONS: ReadonlySet<string> = new Set(CATALOGUE_SECTIONS);
export const isCatalogueSection = (name: string): name is CatalogueSection => SECTIONS.has(name);

/** One thing the agent can look up: a line kind, a plan row, a recipe, a content name, a trait, a
 *  concept or a type apply_edits writes. */
export interface CatalogueEntry {
  readonly section: CatalogueSection;
  readonly name: string;
  /** Every field with its value type, optional mark and neutral value; null for a bare name. */
  readonly signature: string | null;
  /** One English line: the sentence template, the purpose, or what the name is. */
  readonly sentence: string;
  /** A value that passes the format's schema, as one line of JSON; null where none applies. */
  readonly example: string | null;
  /** Short facts beside the sentence: caps, side effects, shortcuts that write the kind. */
  readonly notes: readonly string[];
  /** Words search finds the entry by beyond its name and sentence: fields, aliases, original names. */
  readonly terms: readonly string[];
  /** Legend keys its signature uses, explained once per response. */
  readonly legend: readonly string[];
}

/** What every section holds, as the sections overview says it. */
export const SECTION_TEXTS: { readonly [S in CatalogueSection]: string } = {
  conditions: 'condition kinds of a rule, with fields and an example line',
  actions: 'action kinds of a rule, with fields and an example line',
  plan: "a computer seat's plan: its seat fields, condition kinds and task kinds; apply_edits writes them with type plan",
  recipes: 'ready-made groups of rules a recipe op of apply_edits writes, with their params',
  tribe: 'tribe names: civilizations, monsters and animal species',
  job: 'job names (professions), each with the fields a person of it is named by',
  vehicleType: 'vehicle type names',
  good: 'good names',
  houseType: 'house type names (what a building is)',
  house: 'building looks: a house type of a building set, with its variant and its stages',
  sound: 'the sounds a playSound line plays',
  chestType: "a chest's contents, which a placeChest line lays it with",
  traits: 'person traits, animal traits, chest contents, building traits and named presets',
  concepts:
    "how rules and plans run (passes, require, repeat, timePassed, chaining, endings, scopes, stock, objectives, fighting, headquarters, the plan playbook) and the fine print of each tool's arguments (ops, lineOps, planOps, ifMatch, names, answers, details, filters, anchors, spots, terrain, catalogue)",
  entities: 'each type apply_edits writes: its value, what its other ops take and an example op',
};
