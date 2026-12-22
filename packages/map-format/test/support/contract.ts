import {
  Amount,
  AssetId,
  CHEST_TYPES,
  ChestType,
  ContentName,
  Count,
  Int32,
  LANGUAGES,
  MAX_SUB_MAPS,
  Seat,
  Stance,
  SubMapId,
} from '@open-northland/data';
import { z } from 'zod';
import {
  ASSET_EXTENSIONS,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_PICTURE_SIDE,
  maxRecordingSeconds,
  RECORDING_PROFILES,
} from '../../src/assets.js';
import { listCapOf, MAX_LIST_ENTRIES, MAX_LONG_LIST_ENTRIES } from '../../src/bounded.js';
import { LanguageCode, MAX_RECORD_LANGUAGES } from '../../src/canonical.js';
import { NAME_SPACE } from '../../src/content/aliases.js';
import {
  BRIEFING_DEFAULTS,
  META_DEFAULTS,
  SCRIPT_DEFAULTS,
  TERRAIN_DEFAULTS,
  TEXTS_DEFAULTS,
} from '../../src/defaults.js';
import {
  EDITOR_DOCUMENT_SUFFIX,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FILE_PATTERNS,
  MAX_EDITOR_DOCUMENT_BYTES,
  MAX_MAP_DOCUMENT_BYTES,
  MAX_MAP_FILES,
  MAX_STORED_MAP_FILES,
} from '../../src/files.js';
import * as ids from '../../src/ids.js';
import { MAX_PAGE_PARAGRAPHS } from '../../src/lower/page.js';
import { MetaShape } from '../../src/meta.js';
import { MAX_RULE_LINES, MAX_SCRIPT_RULES, ScriptShape } from '../../src/script/document.js';
import type { LineField } from '../../src/script/line-table.js';
import { LINE_VALUES, NAMED_FORMS } from '../../src/script/line-values.js';
import { CONDITION_MODIFIERS, GOAL_FIELDS, RESULT_FIELDS } from '../../src/script/lines.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  type MaskTable,
  maskTableOf,
  PERSON_TRAITS,
  UNNAMED_BIT,
} from '../../src/script/masks.js';
import { NUMBER_SOURCE_FIELDS, NumberSource } from '../../src/script/numbers.js';
import {
  MAX_DICTIONARY_NAMES,
  MAX_TRANSITION_RECORDS,
  TERRAIN_LANE_BOUNDS,
  TRANSITION_VARIANTS,
} from '../../src/terrain/decoded.js';
import { TerrainShape } from '../../src/terrain/document.js';
import { BriefingShape } from '../../src/texts/briefing.js';
import { TextsShape } from '../../src/texts/document.js';
import { REFUSAL_REASON_IDS, VALIDATION_STAGES } from '../../src/validate/findings.js';
import { FIRST_MAP_FORMAT, MAP_FORMAT_VERSION, RELEASE_PATTERN } from '../../src/version.js';
import { CONTRACT_FILE, SCHEMA_DIRECTORY } from './corpus-files.js';
import { refinementsOf } from './coverage.js';
import { formatJson } from './json.js';

/** The schemas several fields share, written once under their name in each document's `$defs`. */
const SHARED: Readonly<Record<string, z.ZodType>> = {
  MapId: ids.MapId,
  SubMapId,
  CampaignPair: ids.CampaignPair,
  RuleId: ids.RuleId,
  FolderId: ids.FolderId,
  PointId: ids.PointId,
  AreaId: ids.AreaId,
  SquareId: ids.SquareId,
  RouteId: ids.RouteId,
  PeopleGroupId: ids.PeopleGroupId,
  VehicleGroupId: ids.VehicleGroupId,
  BuildingGroupId: ids.BuildingGroupId,
  AnimalGroupId: ids.AnimalGroupId,
  GroupId: ids.GroupId,
  UnitId: ids.UnitId,
  TributeId: ids.TributeId,
  ButtonId: ids.ButtonId,
  QuestionId: ids.QuestionId,
  SignalId: ids.SignalId,
  ConditionId: ids.ConditionId,
  ConditionRef: ids.ConditionRef,
  CounterId: ids.CounterId,
  SharedCounterId: ids.SharedCounterId,
  CounterRef: ids.CounterRef,
  TextId: ids.TextId,
  PageId: ids.PageId,
  AssetId,
  Label: ids.Label,
  Seat,
  Int32,
  Count,
  Amount,
  ContentName,
  ChestType,
  Stance,
  LanguageCode,
  NumberSource,
  ...Object.fromEntries(Object.entries(LINE_VALUES).map(([name, schema]) => [`line.${name}`, schema])),
};
/** The patterns `schema`'s own checks hold a text to, which zod leaves out of a template literal's. */
const patterns = (schema: z.core.$ZodType): string[] =>
  (schema._zod.def.checks ?? []).flatMap((check) => {
    const def = check._zod.def as { readonly check: string; readonly pattern?: RegExp };
    return def.check === 'string_format' && def.pattern !== undefined ? [def.pattern.source] : [];
  });

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The JSON Schema zod writes of `schema` as a reader accepts it, every part inline: lists and records
 *  with the length the reader bounds them to, a text with the pattern its checks hold it to, mask names
 *  with their names, a field that may only be absent as such, and each check a JSON Schema cannot
 *  state as `x-checks`. */
function inlineSchema(schema: z.ZodType): JsonObject {
  const { $schema: _, ...body } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      const type = zodSchema._zod.def.type;
      if (type === 'undefined') jsonSchema.not = {};
      const cap = listCapOf(zodSchema);
      if (cap !== undefined && type === 'array') jsonSchema.maxItems ??= cap;
      if (cap !== undefined && type === 'record') jsonSchema.maxProperties = cap;
      const [pattern, ...more] = patterns(zodSchema);
      if (pattern !== undefined && more.length === 0) jsonSchema.pattern = pattern;
      if (more.length > 0) jsonSchema.allOf = patterns(zodSchema).map((each) => ({ pattern: each }));
      const checks = refinementsOf(zodSchema);
      if (checks.length > 0) jsonSchema['x-checks'] = checks;
      const table = maskTableOf(zodSchema);
      if (table !== undefined)
        jsonSchema.anyOf = [{ enum: Object.keys(table) }, { pattern: UNNAMED_BIT.source }];
    },
  });
  return body;
}

/** Each shared schema as written inline, and the name a part written the same way refers to: the first
 *  of several shared schemas written alike. Told apart by what zod writes, not by which module made
 *  them, so a schema loaded twice still finds its name. */
const SHARED_JSON = new Map(Object.entries(SHARED).map(([name, schema]) => [name, inlineSchema(schema)]));
const SHARED_NAMES = new Map<string, string>();
for (const [name, json] of SHARED_JSON) {
  const text = JSON.stringify(json);
  if (!SHARED_NAMES.has(text)) SHARED_NAMES.set(text, name);
}

/** `node` with every part written as a shared schema is replaced by a reference to its name in `defs`. */
function withReferences(node: unknown, defs: Map<string, unknown>, own: string | null): unknown {
  if (Array.isArray(node)) return node.map((entry) => withReferences(entry, defs, null));
  if (!isObject(node)) return node;
  const name = SHARED_NAMES.get(JSON.stringify(node));
  if (name !== undefined && name !== own) {
    if (!defs.has(name)) {
      defs.set(name, null);
      defs.set(name, withReferences(SHARED_JSON.get(name), defs, name));
    }
    return { $ref: `#/$defs/${name}` };
  }
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, withReferences(value, defs, null)]),
  );
}

/** The JSON Schema of a document as a reader accepts it (`inlineSchema`), each shared schema under its
 *  name in `$defs`, in name order. */
export function documentSchema(schema: z.ZodType): unknown {
  const defs = new Map<string, unknown>();
  const body = withReferences(inlineSchema(schema), defs, null);
  const named = [...defs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...(isObject(body) ? body : {}),
    ...(named.length === 0 ? {} : { $defs: Object.fromEntries(named) }),
  };
}

/** What every format version keeps of a map's meta document, read before anything else of it. */
const ENVELOPE = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    header: {
      type: 'object',
      properties: { format: { type: 'integer', minimum: FIRST_MAP_FORMAT } },
      required: ['format'],
    },
    identity: {
      type: 'object',
      properties: {
        saved: {
          type: 'object',
          properties: { release: { type: 'string', pattern: RELEASE_PATTERN.source } },
        },
      },
    },
  },
  required: ['header'],
};

/** Each kind's fields in the order a line writes them: the value each holds, what it reads as when
 *  left out, and a `?` after the name of one a line may leave out to hold nothing. */
const lineKinds = (fields: Readonly<Record<string, readonly LineField[]>>) =>
  Object.fromEntries(
    Object.entries(fields).map(([kind, list]) => [
      kind,
      list.map((field) => {
        const held = `${field.name}${field.optional === true ? '?' : ''}: ${field.value}`;
        return 'default' in field ? `${held} = ${JSON.stringify(field.default)}` : held;
      }),
    ]),
  );

/** Each name of a mask table with the bit it stands for. */
const maskBits = (table: MaskTable) =>
  Object.fromEntries(Object.keys(table).map((name) => [name, bitOfName(table, name)]));

/** The format's contract besides its document schemas: files, limits, refusals, defaults, line kinds,
 *  masks, the chest types' numbers, name spaces and the language order records are written in. Written with sorted keys, so only
 *  a list says an order. */
const contract = () => ({
  format: MAP_FORMAT_VERSION,
  files: {
    documents: MAP_DOCUMENT_SUFFIXES,
    subMapDocument: '.sub-<subMapId><document suffix>',
    /** The editor's own document: no document of the format, which a map may leave out and a reader
     *  that cannot use it drops; the game never reads it. */
    editorDocument: {
      suffix: EDITOR_DOCUMENT_SUFFIX,
      maxBytes: MAX_EDITOR_DOCUMENT_BYTES,
      optional: true,
      droppable: true,
    },
    assets: ASSET_EXTENSIONS,
    patterns: Object.fromEntries(
      Object.entries(MAP_FILE_PATTERNS).map(([kind, pattern]) => [kind, pattern.source]),
    ),
  },
  limits: {
    documentBytes: MAX_MAP_DOCUMENT_BYTES,
    assets: MAX_MAP_ASSETS,
    assetBytes: MAX_MAP_ASSET_BYTES,
    pictureSide: MAX_PICTURE_SIDE,
    recordingProfiles: Object.fromEntries(
      Object.entries(RECORDING_PROFILES).map(([profile, setting]) => [
        profile,
        { ...setting, seconds: maxRecordingSeconds(profile as keyof typeof RECORDING_PROFILES) },
      ]),
    ),
    subMaps: MAX_SUB_MAPS,
    files: MAX_MAP_FILES,
    storedFiles: MAX_STORED_MAP_FILES,
    listEntries: MAX_LIST_ENTRIES,
    longListEntries: MAX_LONG_LIST_ENTRIES,
    scriptRules: MAX_SCRIPT_RULES,
    ruleLines: MAX_RULE_LINES,
    recordLanguages: MAX_RECORD_LANGUAGES,
    labelChars: ids.MAX_LABEL_CHARS,
    pageParagraphs: MAX_PAGE_PARAGRAPHS,
    dictionaryNames: MAX_DICTIONARY_NAMES,
    transitionRecords: MAX_TRANSITION_RECORDS,
    transitionVariants: TRANSITION_VARIANTS,
    terrainLanes: TERRAIN_LANE_BOUNDS,
  },
  validationStages: VALIDATION_STAGES,
  refusals: [...REFUSAL_REASON_IDS].sort(),
  defaults: {
    terrain: TERRAIN_DEFAULTS,
    script: SCRIPT_DEFAULTS,
    meta: META_DEFAULTS,
    texts: TEXTS_DEFAULTS,
    briefing: BRIEFING_DEFAULTS,
  },
  lines: {
    conditions: lineKinds(GOAL_FIELDS),
    /** Keys a condition of any kind may carry after its kind, each optional. */
    conditionModifiers: Object.keys(CONDITION_MODIFIERS),
    actions: lineKinds(RESULT_FIELDS),
    /** The numbers a field may read from the running map. */
    numberSources: lineKinds(NUMBER_SOURCE_FIELDS),
    namedForms: [...NAMED_FORMS].map(String).sort(),
  },
  masks: {
    personTraits: maskBits(PERSON_TRAITS),
    animalTraits: maskBits(ANIMAL_TRAITS),
    chestContents: maskBits(CHEST_CONTENTS),
    buildingTraits: maskBits(BUILDING_TRAITS),
    unnamedBit: UNNAMED_BIT.source,
  },
  chestTypes: CHEST_TYPES,
  contentNameSpaces: NAME_SPACE,
  languageOrder: LANGUAGES,
});

/** The documents whose schemas the contract holds, by the file each is written to. */
const DOCUMENT_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  terrain: TerrainShape,
  script: ScriptShape,
  meta: MetaShape,
  texts: TextsShape,
  briefing: BriefingShape,
};

/** The files of the format's contract by their path in a corpus directory: the contract, and the JSON
 *  Schema of every document and of the version envelope. */
export function formatContractFiles(): Map<string, string> {
  return new Map([
    [CONTRACT_FILE, formatJson(contract(), true)],
    [`${SCHEMA_DIRECTORY}/envelope.json`, formatJson(ENVELOPE)],
    ...Object.entries(DOCUMENT_SCHEMAS).map(
      ([document, schema]) =>
        [`${SCHEMA_DIRECTORY}/${document}.json`, formatJson(documentSchema(schema))] as const,
    ),
  ]);
}
