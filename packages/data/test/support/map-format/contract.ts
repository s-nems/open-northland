import { z } from 'zod';
import { LANGUAGES } from '../../../src/languages.js';
import {
  ASSET_EXTENSIONS,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_PICTURE_SIDE,
  MAX_RECORDING_SECONDS,
  RECORDING_BITRATE,
  RECORDING_CHANNELS,
} from '../../../src/map-format/assets.js';
import { listCapOf, MAX_LIST_ENTRIES, MAX_LONG_LIST_ENTRIES } from '../../../src/map-format/bounded.js';
import { BriefingShape } from '../../../src/map-format/briefing.js';
import { LanguageCode, MAX_RECORD_LANGUAGES } from '../../../src/map-format/canonical.js';
import { NAME_SPACE } from '../../../src/map-format/content-aliases.js';
import {
  BRIEFING_DEFAULTS,
  META_DEFAULTS,
  SCRIPT_DEFAULTS,
  TERRAIN_DEFAULTS,
  TEXTS_DEFAULTS,
} from '../../../src/map-format/defaults.js';
import {
  EDITOR_DOCUMENT_SUFFIX,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FILE_PATTERNS,
  MAX_EDITOR_DOCUMENT_BYTES,
  MAX_MAP_DOCUMENT_BYTES,
  MAX_MAP_FILES,
  MAX_STORED_MAP_FILES,
} from '../../../src/map-format/files.js';
import * as ids from '../../../src/map-format/ids.js';
import {
  GOAL_FIELDS,
  LINE_VALUES,
  type LineField,
  NAMED_FORMS,
  RESULT_FIELDS,
} from '../../../src/map-format/lines.js';
import { MAX_PAGE_PARAGRAPHS } from '../../../src/map-format/lower/page.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  type MaskTable,
  maskTableOf,
  PERSON_TRAITS,
  UNNAMED_BIT,
} from '../../../src/map-format/masks.js';
import { MAX_SUB_MAPS, MetaShape } from '../../../src/map-format/meta.js';
import {
  DEATH_DROPS_BOUNDS,
  GEAR_SCHEDULE_BOUNDS,
  SIEGE_BOUNDS,
} from '../../../src/map-format/module-limits.js';
import { ScriptShape } from '../../../src/map-format/script.js';
import { TerrainShape } from '../../../src/map-format/terrain.js';
import {
  MAX_DICTIONARY_NAMES,
  MAX_TRANSITION_RECORDS,
  TERRAIN_LANE_BOUNDS,
  TRANSITION_VARIANTS,
} from '../../../src/map-format/terrain-lanes.js';
import { TextsShape } from '../../../src/map-format/texts.js';
import { REFUSAL_REASON_IDS, VALIDATION_STAGES } from '../../../src/map-format/validate/findings.js';
import { Amount, ContentName, Count, Int32, Stance } from '../../../src/map-format/values.js';
import { FIRST_MAP_FORMAT, MAP_FORMAT_VERSION, RELEASE_PATTERN } from '../../../src/map-format/version.js';
import { CONTRACT_FILE, SCHEMA_DIRECTORY } from '../committed-map.js';
import { formatJson } from './json.js';

/** The schemas several fields share, written once under their name in each document's `$defs`. */
const SHARED: Readonly<Record<string, z.ZodType>> = {
  MapId: ids.MapId,
  SubMapId: ids.SubMapId,
  CampaignPair: ids.CampaignPair,
  RuleId: ids.RuleId,
  FolderId: ids.FolderId,
  PointId: ids.PointId,
  AreaId: ids.AreaId,
  SquareId: ids.SquareId,
  GroupId: ids.GroupId,
  UnitId: ids.UnitId,
  TributeId: ids.TributeId,
  SignalId: ids.SignalId,
  TextId: ids.TextId,
  PageId: ids.PageId,
  AssetId: ids.AssetId,
  Label: ids.Label,
  Seat: ids.Seat,
  Int32,
  Count,
  Amount,
  ContentName,
  Stance,
  LanguageCode,
  ...Object.fromEntries(Object.entries(LINE_VALUES).map(([name, schema]) => [`line.${name}`, schema])),
};
const SHARED_IDS = z.registry<{ id: string }>();
// A line value that is a shared schema keeps the shared schema's name.
for (const [id, schema] of Object.entries(SHARED))
  if (!SHARED_IDS.has(schema)) SHARED_IDS.add(schema, { id });

/** What a JSON Schema cannot say of `schema`: each check of its own by the message it refuses with, one
 *  that names none by what its code says it is. */
function refinements(schema: z.core.$ZodType): string[] {
  return (schema._zod.def.checks ?? []).flatMap((check) => {
    const def = check._zod.def as { readonly check: string; readonly error?: () => unknown };
    if (def.check !== 'custom') return [];
    const message = def.error?.();
    return [typeof message === 'string' ? message : UNNAMED_CHECK];
  });
}
/** How a check without a message of its own is listed. */
const UNNAMED_CHECK = 'a check of its own';

/** The JSON Schema of a document as a reader accepts it: lists and records with the length the
 *  reader bounds them to, mask names with their names, a field that may only be absent as such, and
 *  each check a JSON Schema cannot state as `x-checks`. */
export function documentSchema(schema: z.ZodType): unknown {
  return z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    metadata: SHARED_IDS,
    override: ({ zodSchema, jsonSchema }) => {
      const type = zodSchema._zod.def.type;
      if (type === 'undefined') jsonSchema.not = {};
      const cap = listCapOf(zodSchema);
      if (cap !== undefined && type === 'array') jsonSchema.maxItems ??= cap;
      if (cap !== undefined && type === 'record') jsonSchema.maxProperties = cap;
      const checks = refinements(zodSchema);
      if (checks.length > 0) jsonSchema['x-checks'] = checks;
      const table = maskTableOf(zodSchema);
      if (table !== undefined)
        jsonSchema.anyOf = [{ enum: Object.keys(table) }, { pattern: UNNAMED_BIT.source }];
    },
  });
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

/** Each field of a line by name: the value it holds, and what it reads as when left out. */
const lineKinds = (fields: Readonly<Record<string, readonly LineField[]>>) =>
  Object.fromEntries(
    Object.entries(fields).map(([kind, list]) => [
      kind,
      Object.fromEntries(
        list.map((field) => [
          field.name,
          'default' in field ? { value: field.value, default: field.default } : field.value,
        ]),
      ),
    ]),
  );

/** Each name of a mask table with the bit it stands for. */
const maskBits = (table: MaskTable) =>
  Object.fromEntries(Object.keys(table).map((name) => [name, bitOfName(table, name)]));

/** The format's contract besides its document schemas: files, limits, refusals, defaults, line kinds,
 *  masks, name spaces and the language order records are written in. */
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
    recordingSeconds: MAX_RECORDING_SECONDS,
    recordingBitrate: RECORDING_BITRATE,
    recordingChannels: RECORDING_CHANNELS,
    subMaps: MAX_SUB_MAPS,
    files: MAX_MAP_FILES,
    storedFiles: MAX_STORED_MAP_FILES,
    listEntries: MAX_LIST_ENTRIES,
    longListEntries: MAX_LONG_LIST_ENTRIES,
    recordLanguages: MAX_RECORD_LANGUAGES,
    labelChars: ids.MAX_LABEL_CHARS,
    pageParagraphs: MAX_PAGE_PARAGRAPHS,
    dictionaryNames: MAX_DICTIONARY_NAMES,
    transitionRecords: MAX_TRANSITION_RECORDS,
    transitionVariants: TRANSITION_VARIANTS,
    terrainLanes: TERRAIN_LANE_BOUNDS,
    siege: SIEGE_BOUNDS,
    gearSchedule: GEAR_SCHEDULE_BOUNDS,
    deathDrops: DEATH_DROPS_BOUNDS,
  },
  validationStages: VALIDATION_STAGES,
  refusals: REFUSAL_REASON_IDS,
  defaults: {
    terrain: TERRAIN_DEFAULTS,
    script: SCRIPT_DEFAULTS,
    meta: META_DEFAULTS,
    texts: TEXTS_DEFAULTS,
    briefing: BRIEFING_DEFAULTS,
  },
  lines: {
    conditions: lineKinds(GOAL_FIELDS),
    actions: lineKinds(RESULT_FIELDS),
    namedForms: [...NAMED_FORMS],
  },
  masks: {
    personTraits: maskBits(PERSON_TRAITS),
    animalTraits: maskBits(ANIMAL_TRAITS),
    chestContents: maskBits(CHEST_CONTENTS),
    buildingTraits: maskBits(BUILDING_TRAITS),
    unnamedBit: UNNAMED_BIT.source,
  },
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
    [CONTRACT_FILE, formatJson(contract())],
    [`${SCHEMA_DIRECTORY}/envelope.json`, formatJson(ENVELOPE)],
    ...Object.entries(DOCUMENT_SCHEMAS).map(
      ([document, schema]) =>
        [`${SCHEMA_DIRECTORY}/${document}.json`, formatJson(documentSchema(schema))] as const,
    ),
  ]);
}
