import { describe, expect, it } from 'vitest';
import {
  BRIEFING_DEFAULTS,
  type FormatDefault,
  META_DEFAULTS,
  SCRIPT_DEFAULTS,
  TERRAIN_DEFAULTS,
  TEXTS_DEFAULTS,
} from '../src/defaults.js';
import { MAP_DOCUMENT_SUFFIXES } from '../src/files.js';
import { MetaShape } from '../src/meta.js';
import { ScriptShape } from '../src/script/document.js';
import { TerrainShape } from '../src/terrain/document.js';
import { BriefingShape } from '../src/texts/briefing.js';
import { TextsShape } from '../src/texts/document.js';
import { type Corpus, currentCorpus } from './support/corpus-files.js';
import { loweredCorpus } from './support/lowered.js';
import { optionalFields } from './support/optional-fields.js';

const SCRIPT_SUFFIX = MAP_DOCUMENT_SUFFIXES.script;

/** What becomes of a default field: written out where absent, or left out where it holds the
 *  default. */
type Edit = 'fill' | 'strip';

/**
 * `node` with the field at `path` edited as `edit` says against the default `value`, wherever its
 * parent stands: a list's every entry, a union's member of the kind `[key=a|b]` names. Each change is
 * counted in `changed`.
 */
function withField(
  node: unknown,
  path: readonly string[],
  edit: Edit,
  value: unknown,
  changed: { count: number },
): unknown {
  if (Array.isArray(node)) return node.map((entry) => withField(entry, path, edit, value, changed));
  if (typeof node !== 'object' || node === null) return node;
  const [segment, ...rest] = path;
  if (segment === undefined) return node;
  const match = /^([^[]*)\[(\w+)=([^\]]+)\]$/.exec(segment);
  const key = match?.[1] ?? segment;
  const record = node as Readonly<Record<string, unknown>>;
  const holder = key === '' ? node : record[key];
  if (match !== null) {
    const [, , tag, kinds = ''] = match;
    const member = (entry: unknown) =>
      kinds.split('|').includes(String((entry as Readonly<Record<string, unknown>>)[tag ?? ''] ?? ''));
    const entries = Array.isArray(holder) ? holder : [holder];
    const next = entries.map((entry) =>
      member(entry) ? withField(entry, rest, edit, value, changed) : entry,
    );
    const placed = Array.isArray(holder) ? next : next[0];
    return key === '' ? placed : { ...record, [key]: placed };
  }
  if (rest.length > 0)
    return key in record ? { ...record, [key]: withField(record[key], rest, edit, value, changed) } : node;
  if (edit === 'fill') {
    if (key in record) return node;
    changed.count++;
    return { ...record, [key]: value };
  }
  if (JSON.stringify(record[key]) !== JSON.stringify(value)) return node;
  changed.count++;
  const { [key]: _, ...without } = record;
  return without;
}

/** A path of `defaults.ts` as its segments: a union member stays on the key before it. */
const segments = (path: string): string[] => path.split(/\.(?![^[]*\])/);

const fieldsOf = (schema: unknown) => new Map(optionalFields(schema).map((field) => [field.path, field]));

describe('format defaults', () => {
  it.each([
    ['terrain', TerrainShape, TERRAIN_DEFAULTS],
    ['script', ScriptShape, SCRIPT_DEFAULTS],
    ['meta', MetaShape, META_DEFAULTS],
    ['texts', TextsShape, TEXTS_DEFAULTS],
    ['briefing', BriefingShape, BRIEFING_DEFAULTS],
  ] as const)('name what every optional field of the %s document stands for', (_, schema, defaults) => {
    const fields = fieldsOf(schema);
    expect([...fields.keys()].sort()).toEqual(Object.keys(defaults).sort());
    for (const [path, field] of fields) {
      const named: FormatDefault | undefined = defaults[path];
      // A field parsing fills holds the value its default names.
      if (field.filled !== undefined) expect([path, named]).toEqual([path, field.filled]);
    }
  });

  it('lowers every script of the corpus with its defaults left out as it lowers it with them written out', () => {
    const corpus = currentCorpus();
    const changed = new Map<string, number>();
    const edited = (edit: Edit): Corpus =>
      new Map(
        [...corpus].map(([path, bytes]) => {
          if (!path.endsWith(SCRIPT_SUFFIX)) return [path, bytes];
          let document: unknown = JSON.parse(Buffer.from(bytes).toString('utf8'));
          for (const [field, named] of Object.entries(SCRIPT_DEFAULTS)) {
            if (typeof named !== 'object') continue;
            const count = { count: changed.get(field) ?? 0 };
            document = withField(document, segments(field), edit, named.value, count);
            changed.set(field, count.count);
          }
          return [path, Buffer.from(JSON.stringify(document))];
        }),
      );
    const lowered = loweredCorpus(corpus);
    expect(loweredCorpus(edited('fill'))).toBe(lowered);
    // Every default the table names is written somewhere, so none goes untested.
    expect([...changed].filter(([, count]) => count === 0).map(([field]) => field)).toEqual([]);
    expect(loweredCorpus(edited('strip'))).toBe(lowered);
  });
});
