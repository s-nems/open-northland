import { MAX_MAP_OPTIONS, type SubMapId } from '@open-northland/data';
import { decodedTerrainOf, type MapContent, type MapScopeModel } from '@open-northland/editor/model';
import {
  type DecodedTerrain,
  type MapContentNames,
  type MapDocuments,
  type MapRefusal,
  mapStageRefusals,
  type RefusalReason,
  type ScriptDocument,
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
  'identity.optionOffMain': () => 'Give the option to a counter of the main script.',
  'identity.tooManyOptions': () => `A map gives at most ${MAX_MAP_OPTIONS} options.`,
  'identity.sharedOffMain': () => 'List shared counters in the main script; every sub-map reads them.',
  'references.dangling': () =>
    'Another op of the batch took it away or never made it: keep it, or change the reference in the same batch.',
  'references.wrongKind': () =>
    'Another op of the batch took it away or never made it: keep it, or change the reference in the same batch.',
  'references.placeMoves': () =>
    'This place follows a group or a movePlace action moves it: name another place, or let the place stay.',
  'references.thisSeatOutside': () =>
    'Give the rule its seats, or name a seat: "thisSeat" stands only in a rule with seats (concepts "each seat").',
  'references.perSeatOutside': () =>
    'It is one for each seat (perSeat): name it from a rule with seats, or patch it perSeat false (concepts "each seat").',
  'references.seatRuleAmbiguous': () =>
    'A condition reads, and a plan switches on, the run of its own seat: name the rule from a rule with seats it runs for too, or from the plan of a seat it runs for (concepts "each seat").',
  'references.subMapStartsItself': () =>
    'A sub-map cannot start itself: start another sub-map, or go back with returnToMainMap.',
  'references.subMapCycle': () =>
    'Its starts lead back to this sub-map, which would nest without end: start one that does not.',
  'references.noSeatTribe': () => 'Name the tribe, or the seat the scope lists.',
  'references.ownTribeNamed': () => "Leave the tribe out where it is the seat's own.",
  'contentNames.missing': () => 'Use a name of the data pack; search_catalogue gives them.',
  'contentNames.buildingNotInSet': () =>
    'Name a house type the set has a look of; search_catalogue in "house" lists the looks.',
  'contentNames.buildingVariantRequired': () =>
    'Name one of the variants the set has for the house type; search_catalogue in "house" lists them.',
  'contentNames.unknownBuildingVariant': () =>
    'Name a variant the set has for the house type, or none where it has one look of it.',
  'contentNames.buildingStageOutOfRange': () => "Use a stage from 0 to the look's last.",
  'contentNames.buildingNotStaged': () => 'Leave the stage out: the look has one stage.',
  'contentNames.unofferedFigure': () => 'Name a person his people has a job for; search_catalogue in "job".',
  'contentNames.notAPeople': () => 'Name a tribe that builds, or the monster by its species.',
  'contentNames.noOwnPeople': () => "Name the person's tribe: his seat plays monsters or animals.",
  'contentNames.unfitEquipment': () => 'Give the person goods his job may hold, each in the slot it fills.',
  'contentNames.unfitBody': () => 'Leave hit points and size to the body his job keeps.',
  'contentNames.itemBase': () => 'Choose a content item of the same slot as the custom item’s base.',
  'contentNames.notEquipment': () => 'Give a good that fills an equipment slot.',
  'contentNames.notWeapon': () => "Name goods a soldier fights with, as a figure's weapon names one.",
  'contentNames.notChest': () => 'Lay a closed chest with placeChest, or another object with placeObject.',
  'fit.offMap': () => 'Use a node of the map; read_terrain gives its size.',
  'fit.tooManyTributes': () =>
    'A perSeat tribute takes one slot per seat: use fewer tributes, or make fewer of them perSeat.',
  'fit.pageTextTooLong': (refusal) => {
    const max = refusal.reason === 'fit.pageTextTooLong' ? refusal.params.max : 0;
    return `Write at most ${max} paragraphs in each language, or spread the words over more pages.`;
  },
  'fit.lobbyOffMultiplayer': () =>
    "Change a seat's control in that scope: a scenario's seats are written without a lobby table.",
  'fit.armedProfessionLine': () =>
    'Name the profession without a weapon: a soldier is one job whatever he carries.',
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

/** The script lists whose entries an id or a seat names, and how a refusal names each entry. */
const NAMED_ENTRIES: Readonly<Record<string, (script: ScriptDocument, at: number) => string | undefined>> = {
  computer: (script, at) => seatText(script.computer[at]?.seat, ' plan'),
  seats: (script, at) => seatText(script.seats[at]?.seat, ''),
  units: (script, at) => idText('unit', script.units[at]?.id),
  groups: (script, at) => idText('group', script.groups[at]?.id),
  places: (script, at) => idText('place', script.places[at]?.id),
  signals: (script, at) => idText('signal', script.signals[at]?.id),
  tributes: (script, at) => idText('tribute', script.tributes[at]?.id),
};

const seatText = (seat: number | undefined, more: string): string | undefined =>
  seat === undefined ? undefined : `seat ${seat}${more}`;
const idText = (noun: string, id: string | undefined): string | undefined =>
  id === undefined ? undefined : `${noun} ${id}`;

/** The keys of `path` but its list positions, which a batch's inserts and deletions move. */
const namesOf = (path: readonly (string | number)[]): string =>
  path.filter((key) => typeof key === 'string').join('.');

/**
 * `rule r12`, `page pg2`, `seat 2 plan`: the entity a refusal's path lies in, by its id or seat, and the
 * rest of its path, list positions taken out. An entry of a list without ids (a stance, a start list's
 * row, a lobby offer) is named by its list alone, which the refusal's parameters tell apart.
 */
function entityAt(map: MapContent, refusal: MapRefusal): { readonly entity: string; readonly rest: string } {
  const scope =
    refusal.subMap === null ? map.main : [...map.subMaps].find(([id]) => id === refusal.subMap)?.[1];
  const [list, at, inner, innerAt] = refusal.path;
  const named = (entity: string | undefined, depth: number) =>
    entity === undefined
      ? { entity: String(list ?? ''), rest: namesOf(refusal.path.slice(1)) }
      : { entity, rest: namesOf(refusal.path.slice(depth)) };
  if (scope === undefined || typeof list !== 'string' || typeof at !== 'number') return named(undefined, 0);
  const { script, briefing } = scope;
  if (refusal.document === 'briefing' && list === 'pages')
    return named(idText('page', briefing.pages[at]?.id), 2);
  if (refusal.document !== 'script') return named(undefined, 0);
  if (list === 'folders' && inner === 'rules' && typeof innerAt === 'number')
    return named(idText('rule', script.folders[at]?.rules[innerAt]?.id), 4);
  if (list === 'folders') return named(idText('folder', script.folders[at]?.id), 2);
  return named(NAMED_ENTRIES[list]?.(script, at), 2);
}

/** The reasons the content stage gives once per name over the whole map, at the first place that holds
 *  it: another place holding the name takes it over when that one goes, so they are told apart by the
 *  name alone. */
const ONCE_PER_MAP: ReadonlySet<CheckedReason> = new Set([
  'contentNames.missing',
  'contentNames.buildingNotInSet',
  'contentNames.buildingVariantRequired',
  'contentNames.unknownBuildingVariant',
  'contentNames.buildingStageOutOfRange',
  'contentNames.buildingNotStaged',
  'contentNames.unofferedFigure',
  'contentNames.notAPeople',
  'contentNames.noOwnPeople',
]);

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
      const key = ONCE_PER_MAP.has(reason)
        ? `${reason} ${params}`
        : `${reason} ${refusal.subMap ?? ''} ${refusal.document} ${entity} ${rest} ${params}`;
      found.push({ stage, reason, refusal, key, entity });
    }
  }
  return { found, full };
}

/** `rule r12 (folders.0.rules.3.actions.1.map)`: where a refusal lies, by entity and path. */
const placeText = ({ refusal, entity }: Found): string => `${entity} (${refusal.path.join('.')})`;

/** The parameter naming the data pack a map was checked against, which names nothing to change. */
const PACK_PARAM = 'pack';

/** `kind "good", name "wood"`: what a refusal names, the data pack left out. */
const paramsText = (params: Readonly<Record<string, string | number>>): string =>
  Object.entries(params)
    .filter(([name]) => name !== PACK_PARAM)
    .map(([name, value]) => `${name} ${JSON.stringify(value)}`)
    .join(', ');

function refusalProblem(each: Found): Problem {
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
  const named = paramsText(refusal.params);
  const what = named === '' ? '' : ` (${named})`;
  return problem(null, codeOf(reason), `${where}: the game would refuse the map${what}. ${hint}`);
}

/**
 * The refusals the game would give the map as the batch leaves it that it did not give the map before,
 * each a problem: a batch that passed every op's check never commits a map the game refuses for what it
 * wrote. A refusal the map held before never blocks, nor one of a stage that refused past what it lists.
 */
export function newRefusals(
  ports: Pick<AgentPorts, 'content'>,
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
    else if (!before.full.has(each.stage)) problems.push(refusalProblem(each));
  }
  return problems;
}
