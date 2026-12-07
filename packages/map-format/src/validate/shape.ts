import type { SubMapId } from '@open-northland/data';
import { OWN_RESULT_NAMES } from '@open-northland/data';
import type { z } from 'zod';
import { listRefusalOf } from '../bounded.js';
import type { MapDocuments, MapScope } from '../files.js';
import { listedForMultiplayer, MetaDocument } from '../meta.js';
import { MAX_SCRIPT_RULES, ScriptDocument, scriptRuleCount } from '../script/document.js';
import { PROFESSION_LINE_ARMED, UNARMED_FIGURE_LINES } from '../script/identity.js';
import { RESULT_PICKS } from '../script/lines.js';
import { type DecodedTerrain, decodeTerrain } from '../terrain/decoded.js';
import { TerrainDocument } from '../terrain/document.js';
import { LaneError } from '../terrain/lanes.js';
import { BriefingDocument } from '../texts/briefing.js';
import { TextsDocument } from '../texts/document.js';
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
    const texts = parse(TextsDocument, documents.texts.value, { document: 'texts', subMap });
    const briefing = parse(BriefingDocument, documents.briefing.value, { document: 'briefing', subMap });
    if (ground === null || script === null || texts === null || briefing === null) return null;
    return { terrain: ground, script, texts, briefing };
  };

  const meta = parse(MetaDocument, read.main.meta.value, { document: 'meta', subMap: null });
  const main = scope(read.main, null);
  const subMaps = new Map<SubMapId, MapScope>();
  for (const [id, documents] of read.subMaps) {
    const subMap = scope(documents, id);
    if (subMap !== null) subMaps.set(id, subMap);
  }
  if (meta === null || main === null || !refusals.empty) return refusals;
  const ownRefusals = meta.origin.kind === 'original' ? editorOnlyRefusals : originalOnlyRefusals;
  for (const [id, { script }] of [[null, main] as const, ...subMaps]) {
    ownRefusals(refusals, script, id);
    ruleCountRefusal(refusals, script, id);
    armedProfessionRefusals(refusals, script, id);
    if (script.lobby !== undefined && !(id === null && listedForMultiplayer(meta.listing.types)))
      refusals.push(
        refusal('shape.invalid', { document: 'script', subMap: id }, ['lobby'], {
          detail: LOBBY_OFF_MULTIPLAYER,
        }),
      );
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

/** The lobby table sets up the seats of a map its meta document lists for multiplayer, which alone
 *  makes a map one; on any other script it would say otherwise. */
const LOBBY_OFF_MULTIPLAYER = 'is for the main script of a map listed for multiplayer';

function armedProfessionRefusals(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  const at: FindingDocument = { document: 'script', subMap };
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      for (const list of ['conditions', 'actions'] as const) {
        for (const [lineAt, line] of rule[list].entries()) {
          if (!UNARMED_FIGURE_LINES.has(line.kind) || !('figure' in line)) continue;
          const { figure } = line;
          if (figure !== null && 'weapon' in figure && figure.weapon !== undefined)
            refusals.push(
              refusal(
                'shape.invalid',
                at,
                ['folders', folderAt, 'rules', ruleAt, list, lineAt, 'figure', 'weapon'],
                {
                  detail: PROFESSION_LINE_ARMED,
                },
              ),
            );
        }
      }
    }
  }
}

/** A siege is today's reconstruction of the original's, free to change with the game: only a converted
 *  original, converted again at each content build, holds one. */
export function originalOnlyRefusals(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  if (script.modules.siege !== undefined)
    refusals.push(refusal('shape.originalOnly', { document: 'script', subMap }, ['modules', 'siege'], {}));
}

const OWN_RESULTS: ReadonlySet<string> = new Set(OWN_RESULT_NAMES);

/**
 * A converted original's converter writes no result of our own, and the content stage it
 * runs does not read rule lines: a file that says it is one and holds any is refused.
 */
function editorOnlyRefusals(
  refusals: Findings<MapRefusal>,
  script: ScriptDocument,
  subMap: SubMapId | null,
): void {
  const at: FindingDocument = { document: 'script', subMap };
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      for (const [lineAt, line] of rule.actions.entries()) {
        if (RESULT_PICKS[line.kind].some((pick) => OWN_RESULTS.has(pick.opcode)))
          refusals.push(
            refusal('shape.editorOnly', at, ['folders', folderAt, 'rules', ruleAt, 'actions', lineAt], {}),
          );
      }
    }
  }
}
