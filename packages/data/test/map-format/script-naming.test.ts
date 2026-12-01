import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ScriptShape } from '../../src/map-format/script.js';

type Def = { readonly type: string } & Readonly<Record<string, unknown>>;
const defOf = (schema: unknown): Def => (schema as z.ZodType).def as unknown as Def;

/** A word of the original's or of British spelling the script document names nothing by. */
const BANNED_STEMS = ['player', 'human', 'colour', 'behaviour', 'diplomacy', 'unparsed'];
/** The lists of rule lines, whose names their own tables own. */
const LINE_LISTS: ReadonlySet<string> = new Set(['folders.rules.conditions', 'folders.rules.actions']);
/** A seat's control and a lobby offer say who plays: a person is `human` there. */
const SEAT_CONTROL = /(^seats\.control|^lobby\.offers\.allowed)$/;

interface Walked {
  /** Every key and every text value an enum or a literal takes, with the path it stands at. */
  readonly names: [path: string, name: string][];
  /** The paths of the fields that take both `true` and `false`. */
  readonly booleans: string[];
}

function walk(schema: unknown, path: string, found: Walked): void {
  if (LINE_LISTS.has(path)) return;
  const def = defOf(schema);
  switch (def.type) {
    case 'boolean':
      found.booleans.push(path);
      return;
    case 'enum':
      for (const value of Object.values(def.entries as object)) found.names.push([path, String(value)]);
      return;
    case 'literal':
      for (const value of def.values as unknown[])
        if (typeof value === 'string') found.names.push([path, value]);
      return;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
      walk(def.innerType, path, found);
      return;
    case 'pipe':
      walk(def.in, path, found);
      return;
    case 'array':
      walk(def.element, path, found);
      return;
    case 'union':
      for (const option of def.options as unknown[]) walk(option, path, found);
      return;
    case 'object':
      for (const [key, value] of Object.entries(def.shape as object)) {
        const at = path === '' ? key : `${path}.${key}`;
        found.names.push([at, key]);
        walk(value, at, found);
      }
      return;
    default:
  }
}

describe('the names of the script document outside rule lines', () => {
  const found: Walked = { names: [], booleans: [] };
  walk(ScriptShape, '', found);

  it('walks the whole document', () => {
    const paths = new Set(found.names.map(([path]) => path));
    for (const path of ['seats.color', 'computer.tasks.soldiers.max', 'modules.siege.porters.rangeNodes'])
      expect(paths.has(path), path).toBe(true);
  });

  it('use no word of the original for a seat, a person, a stance or a kept line, and one spelling', () => {
    const banned = found.names.filter(
      ([path, name]) =>
        BANNED_STEMS.some((stem) => name.toLowerCase().includes(stem)) &&
        !(name === 'human' && SEAT_CONTROL.test(path)),
    );
    expect(banned).toEqual([]);
  });

  it('write every flag only as true, so no field takes false', () => {
    expect(found.booleans).toEqual([]);
  });
});
