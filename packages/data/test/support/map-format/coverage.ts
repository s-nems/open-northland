import type { z } from 'zod';
import { isLanguage } from '../../../src/languages.js';
import { LanguageCode } from '../../../src/map-format/canonical.js';
import { maskTableOf, UNNAMED_BIT } from '../../../src/map-format/masks.js';

type Def = { readonly type: string } & Readonly<Record<string, unknown>>;
const defOf = (schema: unknown): Def => (schema as z.ZodType).def as unknown as Def;
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The tag an option of a union takes when its discriminator is absent. */
const ABSENT_TAG = 'absent';
/** The keys of a record by language: a language of this release, and a code a later one added. */
const LANGUAGE_KEYS = ['a known language', 'another language'] as const;
const languageKey = (key: string) => (isLanguage(key) ? LANGUAGE_KEYS[0] : LANGUAGE_KEYS[1]);

/** The one part every name of a mask's unnamed bits stands for. */
const UNNAMED_FORM = 'bit<n>';

/**
 * The parts of a schema a document can use, and which of them documents use. A part belongs to the
 * schema instance that owns it, so a part of a schema shared by several fields is used once any of
 * them uses it: each member of a union, each value of an enum, a boolean's two values, each name of a
 * mask and its unnamed `bit<n>` form, an optional field present and absent, a nullable value null, a
 * record by language keyed by a known language and by another.
 * A part is named by the path it is first met at: keys joined by `.`, a list's entries at the list's
 * path, a record's values as `.*`, a union's member as `[kind=...]`, `{key}` or `(type)`.
 */
export class SchemaCoverage {
  private readonly ids = new Map<unknown, number>();
  private readonly parts = new Map<string, string>();
  private readonly used = new Set<string>();
  private readonly checked: { readonly site: string; readonly messages: readonly string[] }[] = [];

  constructor(
    private readonly schema: unknown,
    root: string,
  ) {
    this.partsOf(schema, root, new Set());
  }

  /** Marks the parts `document`, a document as stored, uses. Throws for a document the schema refuses. */
  use(document: unknown): void {
    this.useOf(this.schema, document, '');
  }

  /** Every check of its own the schema holds, by the path it is first met at and what it refuses with. */
  checks(): readonly { readonly site: string; readonly messages: readonly string[] }[] {
    return this.checked;
  }

  /** The parts no document used, by name. */
  unused(): string[] {
    return [...this.parts].filter(([key]) => !this.used.has(key)).map(([, label]) => label);
  }

  private part(schema: unknown, detail: string, label: string): void {
    this.parts.set(`${this.idOf(schema)}:${detail}`, label);
  }

  private idOf(schema: unknown): number {
    const known = this.ids.get(schema);
    if (known !== undefined) return known;
    const id = this.ids.size;
    this.ids.set(schema, id);
    return id;
  }

  private partsOf(schema: unknown, path: string, seen: Set<unknown>): void {
    if (seen.has(schema)) return;
    seen.add(schema);
    const messages = refinementsOf(schema as z.core.$ZodType);
    if (messages.length > 0) this.checked.push({ site: path, messages });
    const def = defOf(schema);
    switch (def.type) {
      case 'optional':
      case 'default':
      case 'readonly':
      case 'prefault':
        this.partsOf(def.innerType, path, seen);
        return;
      case 'nullable':
        this.part(schema, 'null', `${path} null`);
        this.partsOf(def.innerType, path, seen);
        return;
      case 'pipe': {
        // Every pipe of the format reads its input and transforms it; another would hide parts.
        if (defOf(def.out).type !== 'transform')
          throw new Error(`${path}: a pipe into a schema is not walked`);
        const table = maskTableOf(def.in);
        if (table === undefined) {
          this.partsOf(def.in, path, seen);
          return;
        }
        for (const name of [...Object.keys(table), UNNAMED_FORM])
          this.part(def.in, name, `${path} = ${name}`);
        this.checked.push({ site: path, messages: refinementsOf(def.in as z.core.$ZodType) });
        return;
      }
      case 'array':
        this.partsOf(def.element, path, seen);
        return;
      case 'record':
        if (def.keyType === LanguageCode)
          for (const form of LANGUAGE_KEYS) this.part(schema, form, `${path}.* ${form}`);
        this.partsOf(def.valueType, `${path}.*`, seen);
        return;
      case 'tuple':
        for (const [at, item] of (def.items as unknown[]).entries())
          this.partsOf(item, `${path}.${at}`, seen);
        return;
      case 'object':
        for (const [key, child] of Object.entries(def.shape as object)) {
          const at = `${path}.${key}`;
          for (const form of fieldForms(child)) this.part(schema, `${key} ${form}`, `${at} ${form}`);
          this.partsOf(child, at, seen);
        }
        return;
      case 'union':
        for (const [at, option] of unionMembers(schema).entries()) {
          const member = `${path}${memberLabel(schema, option, at)}`;
          this.part(schema, `#${at}`, member);
          this.partsOf(option, member, seen);
        }
        return;
      case 'enum':
        for (const value of Object.values(def.entries as object))
          this.part(schema, `${value}`, `${path} = ${value}`);
        return;
      case 'boolean':
        for (const value of [true, false]) this.part(schema, `${value}`, `${path} = ${value}`);
        return;
      case 'literal':
        if ((def.values as unknown[]).length > 1)
          throw new Error(`${path}: a literal of several values is not walked`);
        return;
      default:
    }
  }

  private mark(schema: unknown, detail: string, at: string): void {
    const key = `${this.ids.get(schema)}:${detail}`;
    if (!this.parts.has(key)) throw new Error(`${at}: ${detail} is no part of the schema`);
    this.used.add(key);
  }

  private useOf(schema: unknown, value: unknown, at: string): void {
    const def = defOf(schema);
    switch (def.type) {
      case 'optional':
      case 'default':
      case 'readonly':
      case 'prefault':
        if (value !== undefined) this.useOf(def.innerType, value, at);
        return;
      case 'nullable':
        if (value === null) this.mark(schema, 'null', at);
        else this.useOf(def.innerType, value, at);
        return;
      case 'pipe': {
        const table = maskTableOf(def.in);
        if (table === undefined) {
          this.useOf(def.in, value, at);
          return;
        }
        const name = String(value);
        this.mark(def.in, Object.hasOwn(table, name) || !UNNAMED_BIT.test(name) ? name : UNNAMED_FORM, at);
        return;
      }
      case 'array':
        for (const [index, entry] of asList(value, at).entries())
          this.useOf(def.element, entry, `${at}.${index}`);
        return;
      case 'record':
        for (const [key, entry] of Object.entries(asObject(value, at))) {
          if (def.keyType === LanguageCode) this.mark(schema, languageKey(key), at);
          this.useOf(def.valueType, entry, `${at}.${key}`);
        }
        return;
      case 'tuple':
        for (const [index, item] of (def.items as unknown[]).entries())
          this.useOf(item, asList(value, at)[index], `${at}.${index}`);
        return;
      case 'object': {
        const object = asObject(value, at);
        for (const [key, child] of Object.entries(def.shape as object)) {
          const present = object[key] !== undefined;
          const form = present ? 'present' : 'absent';
          if (fieldForms(child).includes(form)) this.mark(schema, `${key} ${form}`, at);
          if (present) this.useOf(child, object[key], `${at}.${key}`);
        }
        return;
      }
      case 'union': {
        const members = unionMembers(schema);
        const index = members.findIndex((member) => (member as z.ZodType).safeParse(value).success);
        const member = members[index];
        if (member === undefined)
          throw new Error(`${at}: no member of the union reads ${JSON.stringify(value)}`);
        this.mark(schema, `#${index}`, at);
        this.useOf(member, value, at);
        return;
      }
      case 'enum':
      case 'boolean':
        this.mark(schema, String(value), at);
        return;
      default:
    }
  }
}

function asList(value: unknown, at: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${at} is no list`);
  return value;
}

function asObject(value: unknown, at: string): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error(`${at} is no object`);
  return value;
}

/** How a document may hold a field of `schema` beside its value: an optional field present or absent; a
 *  field with a default present, as every writer writes it out; any other field never absent. */
function fieldForms(schema: unknown): readonly ('present' | 'absent')[] {
  const def = defOf(schema);
  if (def.type === 'default') return ['present'];
  return def.type === 'optional' && defOf(def.innerType).type !== 'undefined' ? ['present', 'absent'] : [];
}

/** The key a union tells its members apart by: its own discriminator, or `kind` when every member is an
 *  object tagged by it or a union told apart by it. */
function discriminatorOf(union: unknown): string | null {
  const def = defOf(union);
  if (typeof def.discriminator === 'string') return def.discriminator;
  const tagged = (def.options as unknown[]).every((option) => {
    const inner = defOf(option);
    if (inner.type === 'union') return discriminatorOf(option) === 'kind';
    return inner.type === 'object' && tagValues(option, 'kind').length > 0;
  });
  return tagged ? 'kind' : null;
}

/** The members of a union, a member union told apart by the same key spliced in. */
function unionMembers(union: unknown): unknown[] {
  const key = discriminatorOf(union);
  return (defOf(union).options as unknown[]).flatMap((option) =>
    defOf(option).type === 'union' && (key === null || discriminatorOf(option) === key)
      ? unionMembers(option)
      : [option],
  );
}

/** The values the field `key` of a union's member takes: its literal or enum values, `absent` for a
 *  field the member may only leave out, the values of every member of a member union. */
function tagValues(member: unknown, key: string): string[] {
  const def = defOf(member);
  if (def.type === 'union')
    return [...new Set((def.options as unknown[]).flatMap((option) => tagValues(option, key)))];
  if (def.type !== 'object') return [];
  const tag = (def.shape as Readonly<Record<string, unknown>>)[key];
  if (tag === undefined) return [];
  const tagDef = defOf(tag);
  if (tagDef.type === 'literal') return (tagDef.values as unknown[]).map(String);
  if (tagDef.type === 'enum') return Object.values(tagDef.entries as object).map(String);
  return tagDef.type === 'optional' && fieldForms(tag).length === 0 ? [ABSENT_TAG] : [];
}

/** How a member of a union is named after its union's path. */
function memberLabel(union: unknown, member: unknown, index: number): string {
  const key = discriminatorOf(union);
  if (key !== null) return `[${key}=${tagValues(member, key).join('|')}]`;
  const def = defOf(member);
  if (def.type === 'literal') return ` = ${(def.values as unknown[]).join('|')}`;
  if (def.type === 'enum') return ` = ${Object.values(def.entries as object).join('|')}`;
  if (def.type !== 'object') return ` (${def.type === 'template_literal' ? 'id' : def.type})`;
  const others = unionMembers(union).filter((other, at) => at !== index && defOf(other).type === 'object');
  const keys = Object.keys(def.shape as object);
  const own = keys.filter((key) => !others.every((other) => key in (defOf(other).shape as object)));
  return `{${(own.length > 0 ? own : keys).join(',')}}`;
}

/** How a check without a message of its own is named. */
export const UNNAMED_CHECK = 'a check of its own';

/** What a JSON Schema cannot say of `schema`: each check of its own by the message it refuses with, or
 *  {@link UNNAMED_CHECK} for one that names none. */
export function refinementsOf(schema: z.core.$ZodType): string[] {
  return (schema._zod.def.checks ?? []).flatMap((check) => {
    const def = check._zod.def as { readonly check: string; readonly error?: () => unknown };
    if (def.check !== 'custom') return [];
    const message = def.error?.();
    return [typeof message === 'string' ? message : UNNAMED_CHECK];
  });
}
