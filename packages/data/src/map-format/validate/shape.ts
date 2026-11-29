import type { z } from 'zod';
import { ENGINE_RESULTS } from '../../missions/opcodes.js';
import { listRefusalOf } from '../bounded.js';
import { BriefingDocument } from '../briefing.js';
import type { MapDocuments, MapScope } from '../files.js';
import type { SubMapId } from '../ids.js';
import { LaneError } from '../lanes.js';
import { MetaDocument } from '../meta.js';
import { PERSON_BODY_FIELDS, ScriptDocument } from '../script.js';
import { StringsDocument } from '../strings.js';
import { TerrainDocument } from '../terrain.js';
import { type DecodedTerrain, decodeTerrain } from '../terrain-lanes.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';
import type { ReadMap, ReadScope } from './read.js';

/**
 * Stage 4: every document as its strict schema parses it, the terrain's lanes decoded and checked.
 * The schemas bound their lists, so one document yields a bounded number of refusals; once the
 * refusals fill their list no further document is parsed, so the count past it is a least count.
 */
export function parseShapes(read: ReadMap): MapDocuments | Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const parse = <Schema extends z.ZodType>(
    schema: Schema,
    value: unknown,
    at: FindingDocument,
  ): z.output<Schema> | null => {
    if (refusals.full) return null;
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      const path = issue.path.map((key) => (typeof key === 'number' ? key : String(key)));
      const list = listRefusalOf(issue);
      if (list === null) refusals.push(refusal('shape.invalid', at, path, { detail: issue.message }));
      else if (list.list === 'tooLong') {
        refusals.push(refusal('shape.listTooLong', at, path, { length: list.length, max: list.max }));
      } else {
        const rest = { checked: list.checked, length: list.length };
        refusals.push(refusal('shape.uncheckedRest', at, path, rest));
      }
    }
    return null;
  };
  const terrain = (value: unknown, at: FindingDocument): DecodedTerrain | null => {
    const document = parse(TerrainDocument, value, at);
    if (document === null) return null;
    try {
      return decodeTerrain(document);
    } catch (err) {
      if (!(err instanceof LaneError)) throw err;
      refusals.push(refusal('shape.lane', at, err.path.split('.'), { detail: err.message }));
      return null;
    }
  };
  const scope = (documents: ReadScope, subMap: SubMapId | null): MapScope | null => {
    const ground = terrain(documents.terrain.value, { document: 'terrain', subMap });
    const script = parse(ScriptDocument, documents.script.value, { document: 'script', subMap });
    const strings = parse(StringsDocument, documents.strings.value, { document: 'strings', subMap });
    const briefing = parse(BriefingDocument, documents.briefing.value, { document: 'briefing', subMap });
    if (ground === null || script === null || strings === null || briefing === null) return null;
    return { terrain: ground, script, strings, briefing };
  };

  const meta = parse(MetaDocument, read.main.meta.value, { document: 'meta', subMap: null });
  const main = scope(read.main, null);
  const subMaps = new Map<SubMapId, MapScope>();
  for (const [id, documents] of read.subMaps) {
    const subMap = scope(documents, id);
    if (subMap !== null) subMaps.set(id, subMap);
  }
  if (meta === null || main === null || !refusals.empty) return refusals;
  if (meta.origin.kind === 'original') {
    editorOnlyRefusals(refusals, main.script, null);
    for (const [id, subMap] of subMaps) editorOnlyRefusals(refusals, subMap.script, id);
    if (!refusals.empty) return refusals;
  }
  return { meta, main, subMaps };
}

const ENGINE_RESULT_NAMES: ReadonlySet<string> = new Set(ENGINE_RESULTS.map(([name]) => name));
/** The fields of a person only the editor writes. */
const EDITOR_PERSON_FIELDS = ['equipment', ...PERSON_BODY_FIELDS] as const;

/**
 * A converted original skips the content stage, and its converter writes neither a person's equipment,
 * hit points or size nor a result of our own, typed or raw. A file that says it is one and holds any is
 * refused, so no unchecked good reaches a slot and no child a body of his own.
 */
function editorOnlyRefusals(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  const at: FindingDocument = { document: 'script', subMap };
  for (const [row, unit] of script.units.entries()) {
    if (unit.kind !== 'person') continue;
    for (const field of EDITOR_PERSON_FIELDS)
      if (unit[field] !== undefined)
        refusals.push(refusal('shape.editorOnly', at, ['units', row, field], {}));
  }
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      for (const [lineAt, line] of rule.actions.entries()) {
        const op = line.op === 'raw' ? line.tokens[0] : line.op;
        if (op !== undefined && ENGINE_RESULT_NAMES.has(op))
          refusals.push(
            refusal('shape.editorOnly', at, ['folders', folderAt, 'rules', ruleAt, 'actions', lineAt], {}),
          );
      }
    }
  }
}
