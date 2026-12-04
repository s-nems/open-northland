import type { SubMapId } from '@open-northland/data';
import { decodedTerrainOf, type EditableMeta, type MapContent, scopeOf } from '@open-northland/editor/model';
import {
  type DecodedTerrain,
  type MapRefusal,
  referenceRefusals,
  type ScriptDocument,
  validatedScopes,
} from '@open-northland/map-format';
import type { Draft } from './handler.js';
import { type Problem, problem } from './problems.js';

type Terrain = MapContent['main']['terrain'];

/** The reference check reads no terrain, but its scope type holds one: a decode made once per terrain
 *  stands for it however the terrain changed since. */
const decoded = new WeakMap<Terrain, DecodedTerrain>();

function terrainFor(terrain: Terrain): DecodedTerrain {
  const known = decoded.get(terrain);
  if (known !== undefined) return known;
  const made = decodedTerrainOf(terrain);
  decoded.set(terrain, made);
  return made;
}

/** A dangling or wrong-kind reference of the scope's documents, by what it names and where. */
type Named = Extract<MapRefusal, { readonly reason: 'references.dangling' | 'references.wrongKind' }>;

const isNamed = (refusal: MapRefusal): refusal is Named =>
  refusal.reason === 'references.dangling' || refusal.reason === 'references.wrongKind';

/** One key per reference that ignores where in its list it stands, which a batch's inserts move. */
const keyOf = (refusal: Named): string => `${refusal.reason} ${refusal.document} ${refusal.params.id}`;

function namedRefusals(
  meta: EditableMeta,
  documents: Pick<Draft, 'script' | 'texts' | 'briefing'>,
  terrain: Terrain,
) {
  const map = {
    meta,
    main: {
      script: documents.script,
      texts: documents.texts,
      briefing: documents.briefing,
      terrain: terrainFor(terrain),
    },
    subMaps: new Map(),
  };
  return referenceRefusals(map, validatedScopes(map)).listed.filter(isNamed);
}

/** `rule r12`, `page pg2`, `seat 2 plan`: the entity a reference's path lies in. */
function entityAt(script: ScriptDocument, documents: Pick<Draft, 'briefing'>, refusal: Named): string {
  const [list, at, , ruleAt] = refusal.path;
  if (refusal.document === 'briefing' && typeof at === 'number')
    return `page ${documents.briefing.pages[at]?.id ?? at}`;
  if (list === 'folders' && typeof at === 'number' && typeof ruleAt === 'number')
    return `rule ${script.folders[at]?.rules[ruleAt]?.id ?? ruleAt}`;
  if (list === 'computer' && typeof at === 'number') return `seat ${script.computer[at]?.seat ?? at} plan`;
  if (list === 'units' && typeof at === 'number') return `unit ${script.units[at]?.id ?? at}`;
  if (list === 'groups' && typeof at === 'number') return `group ${script.groups[at]?.id ?? at}`;
  return refusal.path.join('.');
}

/**
 * The references the batch leaves dangling or of the wrong kind that the scope's stored documents did
 * not hold, each a problem: a batch that passed every op's check never commits a map the game refuses
 * for a reference it broke.
 */
export function brokenReferences(map: MapContent, scope: SubMapId | null, draft: Draft): Problem[] {
  const stored = scopeOf(map, scope);
  const before = new Map<string, number>();
  for (const refusal of namedRefusals(map.meta, stored, stored.terrain))
    before.set(keyOf(refusal), (before.get(keyOf(refusal)) ?? 0) + 1);
  return namedRefusals(draft.meta, draft, stored.terrain).flatMap((refusal) => {
    const held = before.get(keyOf(refusal)) ?? 0;
    if (held > 0) {
      before.set(keyOf(refusal), held - 1);
      return [];
    }
    const where = entityAt(draft.script, draft, refusal);
    const what =
      refusal.reason === 'references.dangling'
        ? `names "${refusal.params.id}", which the scope does not hold once the batch is applied`
        : `names "${refusal.params.id}", a ${refusal.params.found} where a ${refusal.params.expected} is taken`;
    const message = `${where} (${refusal.path.join('.')}) ${what}. Another op of the batch took it away or never made it: keep it, or change the reference in the same batch.`;
    return [
      problem(null, refusal.reason === 'references.dangling' ? 'danglingReference' : 'wrongKind', message),
    ];
  });
}
