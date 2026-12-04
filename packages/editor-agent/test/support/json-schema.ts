/** The keywords {@link schemaErrors} checks, and the ones that only annotate. A schema using another
 *  keyword throws, so a check never passes by skipping what it does not know. */
const CHECKED = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'enum',
  'const',
  'anyOf',
  'items',
  'minItems',
  'minimum',
  'maximum',
]);
const ANNOTATIONS = new Set(['description', '$schema']);

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function typeHolds(type: unknown, value: unknown): boolean {
  switch (type) {
    case 'object':
      return isObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number';
    case 'integer':
      return Number.isInteger(value);
    case 'null':
      return value === null;
    default:
      throw new Error(`test: unknown JSON schema type ${String(type)}`);
  }
}

/**
 * Where `value` breaks `schema`, by the JSON Schema 2020-12 meaning of the keywords a tool listing
 * uses: every keyword of a schema object applies, siblings of `anyOf` included.
 */
export function schemaErrors(schema: unknown, value: unknown, path = '$'): string[] {
  if (schema === true || (isObject(schema) && Object.keys(schema).length === 0)) return [];
  if (schema === false) return [`${path}: not allowed`];
  if (!isObject(schema)) throw new Error(`test: no schema at ${path}`);
  for (const key of Object.keys(schema))
    if (!CHECKED.has(key) && !ANNOTATIONS.has(key)) throw new Error(`test: unchecked keyword ${key}`);
  const errors: string[] = [];
  if (schema.type !== undefined && !typeHolds(schema.type, value)) errors.push(`${path}: not ${schema.type}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((each) => same(each, value)))
    errors.push(`${path}: not one of ${JSON.stringify(schema.enum)}`);
  if ('const' in schema && !same(schema.const, value))
    errors.push(`${path}: not ${JSON.stringify(schema.const)}`);
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path}: below minimum`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${path}: above maximum`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems)
      errors.push(`${path}: too few`);
    if (schema.items !== undefined)
      for (const [at, each] of value.entries())
        errors.push(...schemaErrors(schema.items, each, `${path}[${at}]`));
  }
  if (isObject(value)) {
    const properties = isObject(schema.properties) ? schema.properties : {};
    for (const key of Array.isArray(schema.required) ? schema.required : [])
      if (!(key in value)) errors.push(`${path}: lacks ${String(key)}`);
    for (const [key, each] of Object.entries(value)) {
      if (key in properties) errors.push(...schemaErrors(properties[key], each, `${path}.${key}`));
      else if (schema.additionalProperties !== undefined)
        errors.push(...schemaErrors(schema.additionalProperties, each, `${path}.${key}`));
    }
  }
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf.map((branch) => schemaErrors(branch, value, path));
    if (!branches.some((each) => each.length === 0)) errors.push(`${path}: matches no anyOf branch`);
  }
  return errors;
}
