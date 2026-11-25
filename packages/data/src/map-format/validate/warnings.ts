import { mapHoldsNode } from '../../map-modules/fit.js';
import type { ComputerSeat } from '../computer.js';
import type { MapDocuments } from '../files.js';
import { AssetId, SEAT_MAX } from '../ids.js';
import { GOAL_FIELDS, type LineValue } from '../lines.js';
import type { Rule, ScriptDocument } from '../script.js';
import type { ContentNameIndex } from './content.js';
import {
  type FindingDocument,
  type FindingPath,
  Findings,
  type MapWarning,
  type WarningId,
  warning,
} from './findings.js';
import { forEachRuleLine, storedIn } from './lines.js';
import { assetReferences } from './references.js';
import type { ScopeIds, ValidatedScope } from './scope.js';

const META: FindingDocument = { document: 'meta', subMap: null };
/** The line values that hold a seat. */
const SEAT_VALUES: ReadonlySet<LineValue> = new Set(['seat', 'wildSeat', 'everySeat']);
/** The field value in which the game reads script player 20 as no seat. */
const UNREAD_WILD: LineValue = 'seat';
/** The field value of a time condition. */
const TIME: LineValue = 'seconds';
const WHOLE_MAP_SUBJECT = 'map';
const SEAT_SUBJECT = /^seat(0|[1-9][0-9]*)$/;
const CELL_SUBJECT = /^cell(0|[1-9][0-9]*)$/;

/**
 * What the map loads with and its author may want to look at. Warnings never stop a load, and they
 * are found whether or not a later stage refuses the map. A room copy does not hold its sub-maps.
 */
export function mapWarnings(
  map: MapDocuments,
  scopes: readonly ValidatedScope[],
  index: ContentNameIndex,
  holdsSubMaps: boolean,
): Findings<MapWarning> {
  const warnings = new Findings<MapWarning>();
  const { meta } = map;
  const { language } = meta;
  const original = meta.origin.kind === 'original';

  const text = (path: FindingPath, value: Readonly<Partial<Record<string, string>>> | undefined) => {
    if (value !== undefined && value[language] === undefined) {
      warnings.push(warning('meta.missingMainLanguage', META, path, { language }));
    }
  };
  text(['title'], meta.title);
  text(['description'], meta.description);
  text(['listing', 'mode', 'name'], meta.listing.mode?.name);
  text(['listing', 'mode', 'detail'], meta.listing.mode?.detail);
  for (const [at, subMap] of meta.subMaps.entries()) text(['subMaps', at, 'title'], subMap.title);

  const referenced = new Set(assetReferences(map, scopes).map((reference) => reference.id));
  for (const [at, asset] of meta.assets.entries()) {
    if (!referenced.has(asset.id)) {
      warnings.push(warning('meta.unreferencedAsset', META, ['assets', at], { asset: asset.id }));
    }
  }
  const { folder } = meta.ending;
  if (folder !== undefined && scopes[0]?.ids.folders.has(folder) !== true) {
    warnings.push(warning('meta.danglingEndingFolder', META, ['ending', 'folder'], { id: folder }));
  }
  const assets = new Set(meta.assets.map((asset) => asset.id));
  const scopeByName = new Map(scopes.map((scope) => [scope.subMap ?? '', scope]));
  // A room copy holds no sub-map, so it cannot tell whether a mark on a listed one is stale.
  const unheld = new Set<string>(holdsSubMaps ? [] : meta.subMaps.map((subMap) => subMap.id));
  for (const [at, mark] of meta.intended.entries()) {
    const scopeName = mark.subject.slice(0, Math.max(0, mark.subject.indexOf('/')));
    if (!unheld.has(scopeName) && !subjectExists(mark.subject, scopeByName, assets)) {
      warnings.push(warning('meta.staleIntendedMark', META, ['intended', at], mark));
    }
  }

  for (const scope of scopes) {
    const { subMap, documents, ids } = scope;
    const { terrain, script, strings } = documents;
    const ground: FindingDocument = { document: 'terrain', subMap };
    const unknown = (
      id: Extract<WarningId, `terrain.${string}`>,
      path: FindingPath,
      names: readonly string[],
      known: ReadonlySet<string>,
    ) => {
      for (const [at, name] of names.entries()) {
        if (!known.has(name)) warnings.push(warning(id, ground, [...path, at], { name }));
      }
    };
    unknown('terrain.unknownMaterial', ['materials', 'names'], terrain.materials.names, index.materials);
    unknown('terrain.unknownPattern', ['ground', 'patterns'], terrain.ground.patterns, index.patterns);
    unknown(
      'terrain.unknownTransition',
      ['transitions', 'records'],
      terrain.transitions.records,
      index.transitions,
    );
    // On any other map an unknown object type is a content name the game refuses.
    if (original)
      unknown('terrain.unknownObjectType', ['objects', 'types'], terrain.objects.types, index.landscape);

    for (const [id, record] of Object.entries(strings.texts)) {
      if (record[language] === undefined) {
        const at: FindingDocument = { document: 'strings', subMap };
        warnings.push(warning('strings.missingMainLanguage', at, ['texts', id], { id, language }));
      }
    }
    scriptWarnings(script, ids, { document: 'script', subMap }, terrain, warnings);
  }
  return warnings;
}

function scriptWarnings(
  script: ScriptDocument,
  ids: ScopeIds,
  at: FindingDocument,
  size: { readonly width: number; readonly height: number },
  warnings: Findings<MapWarning>,
): void {
  const unlisted = new Set<number>();
  /** Warns once per seat the roster lacks, at the first place that names it. */
  const seat = (path: FindingPath, value: unknown) => {
    if (typeof value !== 'number' || ids.seats.has(value) || unlisted.has(value)) return;
    unlisted.add(value);
    warnings.push(warning('script.unlistedSeat', at, path, { seat: value }));
  };
  for (const [row, offer] of (script.lobby?.offers ?? []).entries())
    seat(['lobby', 'offers', row, 'seat'], offer.seat);
  for (const [row, hidden] of (script.lobby?.hidden ?? []).entries()) seat(['lobby', 'hidden', row], hidden);
  for (const [row, relation] of script.relations.entries()) {
    seat(['relations', row, 'from'], relation.from);
    seat(['relations', row, 'to'], relation.to);
  }
  for (const [row, lock] of script.relationLocks.entries()) {
    seat(['relationLocks', row, 'a'], lock.a);
    seat(['relationLocks', row, 'b'], lock.b);
  }
  for (const [row, place] of script.places.entries()) {
    if (!mapHoldsNode(size, place.hx, place.hy)) {
      warnings.push(warning('script.placeOffMap', at, ['places', row], { id: place.id }));
    }
  }
  for (const [row, unit] of script.units.entries()) seat(['units', row, 'seat'], unit.seat);
  for (const [row, paper] of script.start.papers.entries())
    seat(['start', 'papers', row, 'seat'], paper.seat);
  for (const [row, permission] of script.start.permissions.entries()) {
    seat(['start', 'permissions', row, 'seat'], permission.seat);
  }

  forEachRuleLine(script, ({ path, line, fields }) => {
    if (line.op === 'raw') {
      warnings.push(warning('script.rawLine', at, path, { op: line.tokens[0] ?? '' }));
    }
    for (const field of fields) {
      const value = storedIn(line, field.name);
      const fieldPath = [...path, field.name];
      if (SEAT_VALUES.has(field.value)) seat(fieldPath, value);
      if (field.value === UNREAD_WILD && value === 'wild') {
        warnings.push(warning('script.wildSeatUnread', at, fieldPath, {}));
      }
      if (field.value === 'animals' && typeof value === 'string' && ids.groups.get(value) === 'buildings') {
        warnings.push(warning('script.animalsReadBuildings', at, fieldPath, { id: value }));
      }
    }
  });
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      if (rule.repeat !== true || isTimed(rule.conditions)) continue;
      warnings.push(
        warning('script.repeatWithoutTime', at, ['folders', folderAt, 'rules', ruleAt], { id: rule.id }),
      );
    }
  }
  for (const [row, computer] of script.computer.entries()) {
    seat(['computer', row, 'seat'], computer.seat);
    for (const [path, value] of computerSeats(computer)) seat(['computer', row, ...path], value);
  }
}

/** The seats a computer seat's conditions and tasks name; a named form is no seat. */
function computerSeats(computer: ComputerSeat): (readonly [FindingPath, number | string])[] {
  const seats: (readonly [FindingPath, number | string])[] = [];
  for (const [row, condition] of computer.conditions.entries()) {
    const path = ['conditions', row];
    if (condition.kind === 'onDiplomacyChange') {
      seats.push([[...path, 'from'], condition.from], [[...path, 'to'], condition.to]);
    } else if (condition.kind === 'onPlayerSeen') {
      seats.push([[...path, 'seer'], condition.seer], [[...path, 'seen'], condition.seen]);
    } else if ('player' in condition) seats.push([[...path, 'player'], condition.player]);
  }
  for (const [row, task] of computer.tasks.entries()) {
    if (task.kind === 'changeDiplomacy') seats.push([['tasks', row, 'player'], task.player]);
  }
  return seats;
}

/**
 * Whether an intended mark's subject, `<scope>/<id>`, names something the map has: the map itself, a
 * seat, a cell of the scope's terrain, an id its documents declare, or, in the empty scope only, a
 * listed asset.
 */
function subjectExists(
  subject: string,
  scopes: ReadonlyMap<string, ValidatedScope>,
  assets: ReadonlySet<string>,
): boolean {
  const slash = subject.indexOf('/');
  if (slash < 0) return false;
  const scopeName = subject.slice(0, slash);
  const thing = subject.slice(slash + 1);
  const scope = scopes.get(scopeName);
  if (scope === undefined) return false;
  if (thing === WHOLE_MAP_SUBJECT) return true;
  const seat = SEAT_SUBJECT.exec(thing)?.[1];
  if (seat !== undefined) return Number(seat) <= SEAT_MAX;
  const cell = CELL_SUBJECT.exec(thing)?.[1];
  const { terrain } = scope.documents;
  if (cell !== undefined) return Number(cell) < terrain.width * terrain.height;
  if (AssetId.safeParse(thing).success) return scopeName === '' && assets.has(thing);
  const { places, groups, units, rules, folders, tributes, signals, texts, pages } = scope.ids;
  return [places, groups, units, rules, folders, tributes, signals, texts, pages].some((ids) =>
    ids.has(thing),
  );
}

/** Whether a typed condition among `conditions` holds a time. */
function isTimed(conditions: Rule['conditions']): boolean {
  return conditions.some(
    (line) => line.op !== 'raw' && GOAL_FIELDS[line.op].some((field) => field.value === TIME),
  );
}
