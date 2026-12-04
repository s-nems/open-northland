import { z } from 'zod';
import { ENTITY_TYPES } from './engine.js';
import { OP_KEYS, OP_NAMES, SINGLE_ID_TYPES } from './envelope.js';
import { RECIPE_KEYS } from './recipes/expand.js';
import { RECIPE_OP } from './recipes/table.js';

/** The ops that name no stored entity, so take no id. */
const NO_ID_OPS: readonly string[] = ['create', RECIPE_OP];

const ENVELOPE_KEYS: ReadonlySet<string> = new Set(['op', 'type']);

/** The keys whose value has one type for every op that takes them; the rest differ by op or type. */
const TYPED_KEYS: Readonly<Record<string, z.ZodType>> = {
  as: z.string(),
  if_match: z.string(),
  value: z.object({}),
};

const keys = [...new Set([...OP_KEYS, ...RECIPE_KEYS])].filter((key) => !ENVELOPE_KEYS.has(key));

/**
 * One op as a client lists it: its op and type words, every key some op takes and no other, and an id
 * unless the op makes something new or writes a type the map holds one of. Which op takes which key
 * the engine checks and catalogue concept "ops" tells: a branch per op costs four times as much.
 */
export const OpSchema = z
  .strictObject({
    op: z.enum([...OP_NAMES, RECIPE_OP]),
    type: z.enum(ENTITY_TYPES).optional(),
    ...Object.fromEntries(keys.map((key) => [key, (TYPED_KEYS[key] ?? z.unknown()).optional()])),
  })
  .meta({
    anyOf: [
      { properties: { op: { enum: NO_ID_OPS } } },
      { properties: { type: { enum: SINGLE_ID_TYPES } }, required: ['type'] },
      { required: ['id'] },
    ],
  });

/** `schema` as JSON schema, an object of no named keys listed as `{"type": "object"}` alone. */
export function jsonSchemaOf(schema: z.ZodType): Readonly<Record<string, unknown>> {
  return z.toJSONSchema(schema, {
    io: 'input',
    override: ({ jsonSchema }) => {
      const { properties } = jsonSchema;
      if (properties !== undefined && Object.keys(properties).length === 0) delete jsonSchema.properties;
    },
  });
}
