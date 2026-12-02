import { HALF_CELLS_PER_CELL, type MapCells } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import type { CatalogueText } from '../../model/index.js';
import type { ScriptEdit } from '../script/edit.js';
import { ruleEdit } from '../script/rules.js';

// The modules of a script, each a form of the Mechaniki tab. Every field means what
// the format's module schema states (`@open-northland/data` `map-format/modules.ts`); the map stores a module
// only while it is on (MAP-FORMAT.md "Modules").

type Modules = ScriptDocument['modules'];
export type ModuleName = Extract<keyof Modules, string>;
export type ModuleOf<Name extends ModuleName> = NonNullable<Modules[Name]>;

export const SECONDS_PER_MINUTE = 60;

/** An edit of a module, or why the script stayed as it was. */
export type ModuleEdit<Refusal extends string> = ScriptEdit & { readonly refused: Refusal | null };

/** A node of the half-cell lattice, as a module names its points. */
export interface ModuleNode {
  readonly hx: number;
  readonly hy: number;
}

/** The least and the most a number may hold. */
export interface Bounds {
  readonly min: number;
  readonly max: number;
}

/** Undo step `step` of module `name`'s form, a key under `rules.addons.<name>.steps` of the editor
 *  catalogue. */
export function moduleStep(
  name: ModuleName,
  step: string,
  params: CatalogueText['params'] = {},
): CatalogueText {
  return { key: `rules.addons.${name}.steps.${step}`, params };
}

/** The script with `value` as module `name`, or without the module for null. */
function withModule<Name extends ModuleName>(
  script: ScriptDocument,
  name: Name,
  value: ModuleOf<Name> | null,
): ScriptDocument {
  const others: Modules = { ...script.modules };
  delete others[name];
  return { ...script, modules: value === null ? others : { ...others, [name]: value } };
}

/** An edit of module `name` to `value`, named `step`; `script` itself when `value` is the module in
 *  place, so no step is recorded. */
export function moduleEdit<Name extends ModuleName, Refusal extends string = never>(
  script: ScriptDocument,
  name: Name,
  value: ModuleOf<Name>,
  step: CatalogueText,
): ModuleEdit<Refusal> {
  const next = value === script.modules[name] ? script : withModule(script, name, value);
  return { ...ruleEdit(script, next, step), refused: null };
}

/** The script left as it was, and why. */
export function refusedModuleEdit<Refusal extends string>(
  script: ScriptDocument,
  step: CatalogueText,
  refused: Refusal,
): ModuleEdit<Refusal> {
  return { ...ruleEdit(script, script, step), refused };
}

/** Module `name` of `script`; throws for a script without it, which no edit of the module is made on. */
export function moduleOf<Name extends ModuleName>(script: ScriptDocument, name: Name): ModuleOf<Name> {
  const value = script.modules[name];
  if (value === undefined) throw new Error(`rules: the script has no ${name}`);
  return value;
}

/** Switches module `name` on with `value`, which a form kept or made, or off for null; a module that is
 *  on already stays as it is. */
export function switchModule<Name extends ModuleName>(
  script: ScriptDocument,
  name: Name,
  value: ModuleOf<Name> | null,
): ModuleEdit<never> {
  const step = moduleStep(name, value === null ? 'off' : 'on');
  const on = script.modules[name] !== undefined;
  const next = on === (value !== null) ? script : withModule(script, name, value);
  return { ...ruleEdit(script, next, step), refused: null };
}

/** Throws for a value outside `bounds`, which a form never offers. */
export function assertWithin(value: number, { min, max }: Bounds): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`rules: ${value} lies outside ${min}..${max}`);
}

/** A node the module schemas take, at most `last` on each axis; a form keeps it on the map. */
export function assertNode({ hx, hy }: ModuleNode, last: number): void {
  assertWithin(hx, { min: 0, max: last });
  assertWithin(hy, { min: 0, max: last });
}

/** Throws for a content name the module schemas refuse: empty, or longer than `longest`. */
export function assertSlug(slug: string, longest: number): void {
  if (slug === '' || slug.length > longest) throw new RangeError(`rules: no content name ${slug}`);
}

/** Whether two rows hold the same values, field by field. */
export function sameRow(a: object, b: object): boolean {
  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length && entries.every(([key, value]) => Reflect.get(b, key) === value)
  );
}

/** The node in the middle of a map of `cells`. */
export function middleNode(cells: MapCells): ModuleNode {
  return { hx: (cells.width * HALF_CELLS_PER_CELL) / 2, hy: (cells.height * HALF_CELLS_PER_CELL) / 2 };
}
