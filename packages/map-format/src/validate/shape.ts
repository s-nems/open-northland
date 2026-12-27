import type { SubMapId } from '@open-northland/data';
import { MISSION_RESULTS } from '@open-northland/data';
import type { z } from 'zod';
import { listRefusalOf } from '../bounded.js';
import type { MapDocuments, MapScope } from '../files.js';
import type { MapDocumentKind } from '../header.js';
import { MetaDocument } from '../meta.js';
import { type Group, MAX_SCRIPT_RULES, ScriptDocument, scriptRuleCount } from '../script/document.js';
import { linePick } from '../script/line-table.js';
import { type ActionLine, RESULT_PICKS } from '../script/lines.js';
import { type DecodedTerrain, decodeTerrain } from '../terrain/decoded.js';
import { TerrainDocument } from '../terrain/document.js';
import { LaneError } from '../terrain/lanes.js';
import { BriefingDocument } from '../texts/briefing.js';
import { TextsDocument } from '../texts/document.js';
import { type FindingDocument, Findings, type MapRefusal, refusal } from './findings.js';
import type { ReadMap, ReadScope } from './read.js';

/** What the shape stage makes of each document. */
interface ShapeOutputs {
  readonly meta: MetaDocument;
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}

/**
 * The shape stage's outputs by document text, which a session that checks one map again and again
 * keeps: an equal text in the current format parses to an equal output, so a document unchanged since
 * the last check is not parsed again. It holds the documents of the last check alone, and its outputs
 * are shared between checks, so no reader of a checked map changes it.
 */
export interface ShapeCache {
  /** `kind`'s output of `text`: the last check's, else `make`'s, kept when it is not null. */
  shaped<Kind extends MapDocumentKind>(
    kind: Kind,
    text: string,
    make: () => ShapeOutputs[Kind] | null,
  ): ShapeOutputs[Kind] | null;
  /** A check ended: what it did not read is let go. */
  settle(): void;
}

type ShapeGeneration = { [Kind in MapDocumentKind]: Map<string, ShapeOutputs[Kind]> };

const shapeGeneration = (): ShapeGeneration => ({
  meta: new Map(),
  terrain: new Map(),
  script: new Map(),
  texts: new Map(),
  briefing: new Map(),
});

export function shapeCache(): ShapeCache {
  let last = shapeGeneration();
  let next = shapeGeneration();
  return {
    shaped(kind, text, make) {
      const output = last[kind].get(text) ?? next[kind].get(text) ?? make();
      if (output !== null) next[kind].set(text, output);
      return output;
    },
    settle() {
      last = next;
      next = shapeGeneration();
    },
  };
}

/** A document's text by its kind and sub-map, which the shape stage keys its cache by. */
export type ShapeTexts = (kind: MapDocumentKind, subMap: SubMapId | null) => string | undefined;

/**
 * Stage 4: every document as its strict schema parses it, the terrain's lanes decoded and checked.
 * The schemas bound their lists, so one document yields a bounded number of refusals; once the
 * refusals fill their list no further document is parsed, so the count past it is a least count.
 * `cached` takes the output of a document whose text the last check of its session parsed.
 */
export function parseShapes(
  read: ReadMap,
  cached?: { readonly cache: ShapeCache; readonly texts: ShapeTexts },
): MapDocuments | Findings<MapRefusal> {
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
  /** `make`'s output of a document, or the session's of its text; a refusing document is never kept,
   *  so it is parsed anew and refused as it was. */
  const shaped = <Kind extends MapDocumentKind>(
    kind: Kind,
    subMap: SubMapId | null,
    make: () => ShapeOutputs[Kind] | null,
  ): ShapeOutputs[Kind] | null => {
    const text = cached?.texts(kind, subMap);
    return cached === undefined || text === undefined ? make() : cached.cache.shaped(kind, text, make);
  };
  const scope = (documents: ReadScope, subMap: SubMapId | null): MapScope | null => {
    const ground = shaped('terrain', subMap, () =>
      terrain(documents.terrain.value, { document: 'terrain', subMap }),
    );
    const script = shaped('script', subMap, () =>
      parse(ScriptDocument, documents.script.value, { document: 'script', subMap }),
    );
    const texts = shaped('texts', subMap, () =>
      parse(TextsDocument, documents.texts.value, { document: 'texts', subMap }),
    );
    const briefing = shaped('briefing', subMap, () =>
      parse(BriefingDocument, documents.briefing.value, { document: 'briefing', subMap }),
    );
    if (ground === null || script === null || texts === null || briefing === null) return null;
    return { terrain: ground, script, texts, briefing };
  };

  const meta = shaped('meta', null, () =>
    parse(MetaDocument, read.main.meta.value, { document: 'meta', subMap: null }),
  );
  const main = scope(read.main, null);
  const subMaps = new Map<SubMapId, MapScope>();
  for (const [id, documents] of read.subMaps) {
    const subMap = scope(documents, id);
    if (subMap !== null) subMaps.set(id, subMap);
  }
  if (meta === null || main === null || !refusals.empty) return refusals;
  for (const [id, { script }] of [[null, main] as const, ...subMaps]) {
    if (meta.origin.kind === 'original') editorOnlyRefusals(refusals, script, id);
    ruleCountRefusal(refusals, script, id);
  }
  if (!refusals.empty) return refusals;
  return { meta, main, subMaps };
}

/** The folders hold at most {@link MAX_SCRIPT_RULES} rules together; each folder alone is bounded by its schema. */
function ruleCountRefusal(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  const length = scriptRuleCount(script);
  if (length > MAX_SCRIPT_RULES)
    refusals.push(
      refusal('shape.listTooLong', { document: 'script', subMap }, ['folders'], {
        length,
        max: MAX_SCRIPT_RULES,
      }),
    );
}

const ORIGINAL_RESULTS: ReadonlySet<string> = new Set(MISSION_RESULTS.map(([name]) => name));

/**
 * A converted original's converter writes no result of our own, and the content stage it
 * runs does not read rule lines: a file that says it is one and holds any is refused. A line is ours
 * when the result it runs as is; one no result runs, which lowering refuses, when every result of its
 * kind is.
 */
function editorOnlyRefusals(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  const at: FindingDocument = { document: 'script', subMap };
  const groupKinds: ReadonlyMap<string, Group['kind']> = new Map(
    script.groups.map((group) => [group.id, group.kind]),
  );
  const ours = (line: ActionLine): boolean => {
    const picks = RESULT_PICKS[line.kind];
    const runs = linePick(picks, line, (id) => groupKinds.get(id));
    return runs === undefined
      ? picks.every((pick) => !ORIGINAL_RESULTS.has(pick.opcode))
      : !ORIGINAL_RESULTS.has(runs.opcode);
  };
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      for (const [lineAt, line] of rule.actions.entries()) {
        if (ours(line))
          refusals.push(
            refusal('shape.editorOnly', at, ['folders', folderAt, 'rules', ruleAt, 'actions', lineAt], {}),
          );
      }
    }
  }
}
