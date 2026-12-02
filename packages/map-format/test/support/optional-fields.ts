import type { z } from 'zod';

/** An optional field of a schema: its path, and the value parsing writes for it when it has one. */
export interface OptionalField {
  readonly path: string;
  readonly filled?: { readonly value: unknown };
}

type Def = { readonly type: string } & Readonly<Record<string, unknown>>;
const defOf = (schema: unknown): Def => (schema as z.ZodType).def as unknown as Def;

/**
 * Every optional field `schema` holds, by the path `defaults.ts` names it by: keys joined by `.`, a
 * list's entries at the list's own path, a member of a union told apart by `kind` or `op` as
 * `[kind=<value>]`, the members of a union nested in one member at that member's path, and a record's
 * values as `.*`. A field a member may only leave out is none.
 */
export function optionalFields(schema: unknown, path = ''): OptionalField[] {
  const def = defOf(schema);
  const inner = (part: unknown, at = path) => optionalFields(part, at);
  switch (def.type) {
    case 'optional':
      return defOf(def.innerType).type === 'undefined' ? [] : [{ path }, ...inner(def.innerType)];
    case 'default': {
      const value: unknown = def.defaultValue;
      return [
        { path, filled: { value: typeof value === 'function' ? value() : value } },
        ...inner(def.innerType),
      ];
    }
    case 'nullable':
    case 'readonly':
    case 'prefault':
      return inner(def.innerType);
    case 'pipe':
      return inner(def.in);
    case 'array':
      return inner(def.element);
    case 'record':
      return inner(def.valueType, `${path}.*`);
    case 'object':
      return Object.entries(def.shape as object).flatMap(([key, value]) =>
        inner(value, path === '' ? key : `${path}.${key}`),
      );
    case 'union': {
      const key = typeof def.discriminator === 'string' ? def.discriminator : null;
      return (def.options as unknown[]).flatMap((option) => {
        if (key === null) return inner(option);
        const members = membersOf(option);
        const first = members[0];
        if (first === undefined) return [];
        const tag = defOf((defOf(first).shape as Readonly<Record<string, unknown>>)[key]);
        // A literal names its member by its value, an enum by its values.
        const named = Array.isArray(tag.values) ? tag.values : Object.values(tag.entries as object);
        return members.flatMap((member) => inner(member, `${path}[${key}=${named.map(String).join('|')}]`));
      });
    }
    default:
      return [];
  }
}

/** The objects of a union's member: the member, or each object of a union nested in it. */
const membersOf = (option: unknown): unknown[] =>
  defOf(option).type === 'union' ? (defOf(option).options as unknown[]).flatMap(membersOf) : [option];
