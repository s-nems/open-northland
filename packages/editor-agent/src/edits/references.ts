import type { SubMapId } from '@open-northland/data';
import { decodedTerrainOf, type MapContent, type MapScopeModel } from '@open-northland/editor/model';
import {
  type DecodedTerrain,
  type MapContentNames,
  type MapDocuments,
  type MapRefusal,
  mapStageRefusals,
  type RefusalReason,
  type ValidationStage,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import type { EditCode } from './codes.js';
import { type Draft, draftContent } from './handler.js';
import { type Problem, problem } from './problems.js';

type Terrain = MapContent['main']['terrain'];

/** The game's checks of a map's documents that a batch can fail, run on the map before and after it:
 *  the assets and whether a person seat plays are the author's to settle, as the editor leaves them. */
const CHECKED_STAGES: ReadonlySet<ValidationStage> = new Set([
  'identity',
  'references',
  'contentNames',
  'fit',
]);

/** The reasons of the checked stages, which a refusal of a batch names as its code; a field left empty
 *  is not one, as the editor's own new plan rows leave fields for the author to fill. */
type CheckedReason = Exclude<
  Extract<RefusalReason, `${'identity' | 'references' | 'contentNames' | 'fit'}.${string}`>,
  'references.emptyField'
>;

/** What would work instead of each reason the game would refuse the batch's map for. */
const HINTS: { readonly [Reason in CheckedReason]: (refusal: MapRefusal) => string } = {
  'identity.repeatedId': () => 'Two entries of one list share an id; write each once.',
  'identity.repeatedSeat': () => 'A seat stands twice in one list; list each seat once.',
  'identity.repeatedValue': () => 'A value stands twice in one list; list each once.',
  'identity.repeatedSlot': () => 'Two conditions of the plan hold one slot; give each its own.',
  'identity.repeatedRelation': () => 'A stance between two seats stands twice; write each once.',
  'identity.repeatedRelationFlag': () => 'A flag between two seats stands twice; write each once.',
  'identity.repeatedPageLabel': () => 'Two briefing pages share a label; give each its own.',
  'identity.repeatedAsset': () => 'Two files share an id; keep one.',
  'identity.repeatedGood': () => 'A good stands twice in one stock; list each once.',
  'references.dangling': () =>
    'Another op of the batch took it away or never made it: keep it, or change the reference in the same batch.',
  'references.wrongKind': () =>
    'Another op of the batch took it away or never made it: keep it, or change the reference in the same batch.',
  'references.subMapStartsItself': () =>
    'A sub-map cannot start itself: start another sub-map, or go back with returnToMainMap.',
  'references.subMapCycle': () =>
    'Its starts lead back to this sub-map, which would nest without end: start one that does not.',
  'contentNames.missing': () => 'Use a name of the data pack; search_catalogue gives them.',
  'contentNames.missingHouseLevel': () => "Use a level of the house's chain; search_catalogue gives them.",
  'contentNames.unfitEquipment': () => 'Give the person goods his job may hold, each in the slot it fills.',
  'contentNames.unfitBody': () => 'Leave hit points and size to the body his job keeps.',
  'contentNames.notEquipment': () => 'Give a good that fills an equipment slot.',
  'contentNames.notChest': () => 'Lay a closed chest with placeChest, or another object with placeObject.',
  'contentNames.chestWithoutContents': () => 'Lay a closed chest with placeChest, which holds contents.',
  'fit.offMap': () => 'Use a node of the map; read_terrain gives its size.',
  'fit.unlistedModuleSeat': () => 'Name only seats the scope lists.',
  'fit.pageTextTooLong': (refusal) => {
    const max = refusal.reason === 'fit.pageTextTooLong' ? refusal.params.max : 0;
    return `Write at most ${max} paragraphs in each language, or spread the words over more pages.`;
  },
};

const isChecked = (reason: RefusalReason): reason is CheckedReason => reason in HINTS;

/** The agent's code of each reason: its own for a reference to nothing or of the wrong kind, else the
 *  reason itself. */
function codeOf(reason: CheckedReason): EditCode {
  switch (reason) {
    case 'references.dangling':
      return 'danglingReference';
    case 'references.wrongKind':
      return 'wrongKind';
    default:
      return reason;
  }
}

/** The reference checks read no terrain but its size and names, and a batch writes none of them: a
 *  decode made once per terrain stands for it, the same on both sides of the comparison. */
const decoded = new WeakMap<Terrain, DecodedTerrain>();

function terrainFor(terrain: Terrain): DecodedTerrain {
  const known = decoded.get(terrain);
  if (known !== undefined) return known;
  const made = decodedTerrainOf(terrain);
  decoded.set(terrain, made);
  return made;
}

const documentsOf = (map: MapContent): MapDocuments => {
  const scope = (held: MapScopeModel) => ({ ...held, terrain: terrainFor(held.terrain) });
  return {
    meta: map.meta,
    main: scope(map.main),
    subMaps: new Map([...map.subMaps].map(([id, held]) => [id, scope(held)])),
  };
};

/** `rule r12`, `page pg2`, `seat 2 plan`: the entity a refusal's path lies in, and the rest of its
 *  path, list positions taken out, which a batch's inserts move. */
function entityAt(map: MapContent, refusal: MapRefusal): { readonly entity: string; readonly rest: string } {
  const scope =
    refusal.subMap === null ? map.main : [...map.subMaps].find(([id]) => id === refusal.subMap)?.[1];
  const [list, at, inner, innerAt] = refusal.path;
  const named = (entity: string, depth: number) => ({
    entity,
    rest: refusal.path
      .slice(depth)
      .filter((key) => typeof key === 'string')
      .join('.'),
  });
  if (list === 'modules' && typeof at === 'string') return named(`module ${at}`, 2);
  if (scope === undefined || typeof at !== 'number')
    return named(refusal.path.join('.'), refusal.path.length);
  const { script, briefing } = scope;
  if (refusal.document === 'briefing' && list === 'pages') return named(`page ${briefing.pages[at]?.id}`, 2);
  if (refusal.document !== 'script') return named(`${String(list)} ${at}`, 2);
  if (list === 'folders' && inner === 'rules' && typeof innerAt === 'number')
    return named(`rule ${script.folders[at]?.rules[innerAt]?.id}`, 4);
  if (list === 'folders') return named(`folder ${script.folders[at]?.id}`, 2);
  if (list === 'computer') return named(`seat ${script.computer[at]?.seat} plan`, 2);
  if (list === 'seats') return named(`seat ${script.seats[at]?.seat}`, 2);
  if (list === 'units') return named(`unit ${script.units[at]?.id}`, 2);
  if (list === 'groups') return named(`group ${script.groups[at]?.id}`, 2);
  if (list === 'places') return named(`place ${script.places[at]?.id}`, 2);
  return named(`${String(list)} ${at}`, 2);
}

interface Found {
  readonly stage: ValidationStage;
  readonly reason: CheckedReason;
  readonly refusal: MapRefusal;
  readonly key: string;
  readonly entity: string;
}

/** The checked refusals of `map` by a key that ignores where in its list each stands, and the stages
 *  that refused past the most a stage lists. */
function refusalsOf(map: MapContent, names: MapContentNames) {
  const found: Found[] = [];
  const full = new Set<ValidationStage>();
  for (const { stage, refusals, omitted } of mapStageRefusals(documentsOf(map), null, names)) {
    if (!CHECKED_STAGES.has(stage)) continue;
    if (omitted > 0) full.add(stage);
    for (const refusal of refusals) {
      const { reason } = refusal;
      if (!isChecked(reason)) continue;
      const { entity, rest } = entityAt(map, refusal);
      const params = JSON.stringify(refusal.params);
      const key = `${reason} ${refusal.subMap ?? ''} ${refusal.document} ${entity} ${rest} ${params}`;
      found.push({ stage, reason, refusal, key, entity });
    }
  }
  return { found, full };
}

/** `rule r12 (folders.0.rules.3.actions.1.map)`: where a refusal lies, by entity and path. */
const placeText = ({ refusal, entity }: Found): string => `${entity} (${refusal.path.join('.')})`;

function refusalProblem(ports: Pick<AgentPorts, 'words'>, each: Found): Problem {
  const { refusal, reason } = each;
  const where = placeText(each);
  const hint = HINTS[reason](refusal);
  if (refusal.reason === 'references.dangling' || refusal.reason === 'references.wrongKind') {
    const what =
      refusal.reason === 'references.dangling'
        ? `names "${refusal.params.id}", which the scope does not hold once the batch is applied`
        : `names "${refusal.params.id}", a ${refusal.params.found} where a ${refusal.params.expected} is taken`;
    return problem(null, codeOf(reason), `${where} ${what}. ${hint}`);
  }
  const words = ports.words.text({ key: reason, params: refusal.params }).replace(/\.$/u, '');
  return problem(null, codeOf(reason), `${where}: the game would refuse the map: ${words}. ${hint}`);
}

/**
 * The refusals the game would give the map as the batch leaves it that it did not give the map before,
 * each a problem: a batch that passed every op's check never commits a map the game refuses for what it
 * wrote. A refusal the map held before never blocks, nor one of a stage that refused past what it lists.
 */
export function newRefusals(
  ports: Pick<AgentPorts, 'words' | 'content'>,
  map: MapContent,
  scope: SubMapId | null,
  draft: Draft,
): Problem[] {
  const { names } = ports.content;
  const before = refusalsOf(map, names);
  const after = refusalsOf(draftContent(map, scope, draft), names);
  const held = new Map<string, number>();
  for (const { key } of before.found) held.set(key, (held.get(key) ?? 0) + 1);
  const problems: Problem[] = [];
  for (const each of after.found) {
    const count = held.get(each.key) ?? 0;
    if (count > 0) held.set(each.key, count - 1);
    else if (!before.full.has(each.stage)) problems.push(refusalProblem(ports, each));
  }
  return problems;
}
