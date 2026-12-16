import { namesOwnAsHero, namesOwnPeople } from '@open-northland/data';
import { type AssetKind, assetKindOf } from '../assets.js';
import type { MapDocuments } from '../files.js';
import { computerReferences, conditionRef } from '../script/computer.js';
import { type Group, type ScriptDocument, seatTribes, type Unit } from '../script/document.js';
import {
  LINE_TARGETS,
  type LineTarget,
  NAMED_FORMS,
  SEAT_VALUES,
  storedIn,
  untaggedKind,
} from '../script/lines.js';
import { followingPlaces, movedPlaces } from '../script/places.js';
import { blockTexts, type ConvertedBlock, type PageView } from '../texts/briefing.js';
import { computerFigures, lineFigures, type ScriptFigure, unitFigure } from './figures.js';
import { type FindingDocument, type FindingPath, Findings, type MapRefusal, refusal } from './findings.js';
import { forEachRuleLine } from './lines.js';
import type { ValidatedScope } from './scope.js';
import { type SubMapStart, subMapLoopRefusals } from './sub-map-loops.js';

/** The group kind a unit of each kind belongs to; a signpost joins none. */
const UNIT_GROUPS: Readonly<Partial<Record<Unit['kind'], Group['kind']>>> = {
  building: 'buildings',
  person: 'people',
  monster: 'people',
  animal: 'animals',
  vehicle: 'vehicles',
};
const PICTURE: AssetKind = 'picture';
const RECORDING: AssetKind = 'recording';
const FILM: AssetKind = 'film';
const SUBTITLES: AssetKind = 'subtitles';
/** The groups a view of a person names. */
const PEOPLE: readonly Group['kind'][] = ['people'];
/** The groups a move of the game's view looks at: the game moves it to people, vehicles or buildings. */
const LOOKED_AT: readonly Group['kind'][] = ['people', 'vehicles', 'buildings'];

/**
 * Stage 6: every id a document names exists in its scope and is of the kind the field takes, and no
 * field of a typed line or a computer seat is null. A script names its own texts and briefing and
 * the map's assets and sub-maps, and no sub-map's starts lead back to it. A person, a vehicle and a
 * ban that name no people stand on a seat of the roster, and none names the people of its own seat
 * but a hero, who always names his.
 */
export function referenceRefusals(
  map: MapDocuments,
  scopes: readonly ValidatedScope[],
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const assets = new Map(map.meta.assets.map((asset) => [asset.id, asset.type]));
  const subMaps = new Set<string>(map.meta.subMaps.map((subMap) => subMap.id));
  const starts: SubMapStart[] = [];
  for (const { at, path, id, kind } of assetReferences(map, scopes)) {
    const found = assets.get(id);
    if (found === undefined) refusals.push(refusal('references.dangling', at, path, { id }));
    else if (assetKindOf(found) !== kind)
      refusals.push(refusal('references.wrongKind', at, path, { id, expected: kind, found }));
  }

  for (const { subMap, documents, ids } of scopes) {
    const { script, briefing } = documents;
    const at: FindingDocument = { document: 'script', subMap };
    const known = (path: FindingPath, id: string | undefined, declared: { has(id: string): boolean }) => {
      if (id !== undefined && !declared.has(id))
        refusals.push(refusal('references.dangling', at, path, { id }));
    };
    const ofKind = <Kind extends string>(
      path: FindingPath,
      id: string | undefined,
      declared: ReadonlyMap<string, Kind>,
      takes: (found: Kind) => boolean,
      expected: string,
    ) => {
      if (id === undefined) return;
      const found = declared.get(id);
      if (found === undefined) refusals.push(refusal('references.dangling', at, path, { id }));
      else if (!takes(found))
        refusals.push(refusal('references.wrongKind', at, path, { id, expected, found }));
    };
    const unit = (path: FindingPath, id: string, kind: Unit['kind']) =>
      ofKind(path, id, ids.units, (found) => found === kind, kind);
    /** Null is a field the author has not filled; any other value goes to `check`. */
    const filled = <Value>(path: FindingPath, value: Value | null, check: (value: Value) => void) => {
      if (value === null) refusals.push(refusal('references.emptyField', at, path, {}));
      else check(value);
    };
    /** A field of several kinds of group takes each of `groups`. */
    const named = (
      path: FindingPath,
      target: LineTarget,
      id: string,
      groups: readonly Group['kind'][] = [],
    ) => {
      if (target === 'place') known(path, id, ids.places);
      else if (target === 'group')
        ofKind(path, id, ids.groups, (found) => groups.includes(found), groups.join('|'));
      else if (target === 'rule') known(path, id, ids.rules);
      else if (target === 'counter') known(path, id, ids.counters);
      else if (target === 'text') known(path, id, ids.texts);
      else if (target === 'page') known(path, id, ids.pages);
      else if (target === 'tribute') known(path, id, ids.tributes);
      else if (target === 'signal') known(path, id, ids.signals);
      else if (target === 'subMap') {
        known(path, id, subMaps);
        if (subMap !== null && subMaps.has(id)) starts.push({ from: subMap, to: id, path });
      } else ofKind(path, id, ids.groups, (found) => found === target, target);
    };

    for (const [index, row] of script.seats.entries()) {
      known(['seats', index, 'name'], row.name, ids.texts);
      known(['seats', index, 'shortName'], row.shortName, ids.texts);
    }
    for (const [index, group] of script.groups.entries()) {
      if (group.kind === 'people') known(['groups', index, 'name'], group.name, ids.texts);
    }
    for (const [index, place] of script.places.entries()) {
      if (place.kind !== 'square') known(['places', index, 'follows'], place.follows, ids.groups);
    }
    unitReferences(script, unit, (path, id, kind) =>
      ofKind(path, id, ids.groups, (found) => found === kind, kind),
    );
    const ownTribe = seatTribes(script);
    /** A thing of a people stands at `path` on `seat`, its tribe at `tribePath` when it names one. */
    const ofPeople = (
      path: FindingPath,
      tribePath: FindingPath,
      seat: number | string | undefined,
      tribe: string | undefined,
      namesOwn = false,
    ) => {
      // An unfilled seat is refused as an empty field.
      if (seat === undefined) return;
      const own = typeof seat === 'number' ? ownTribe(seat) : undefined;
      if (tribe === undefined) {
        if (own === undefined) refusals.push(refusal('references.noSeatTribe', at, path, { seat }));
      } else if (typeof seat === 'number' && namesOwnPeople(tribe, own, namesOwn))
        refusals.push(refusal('references.ownTribeNamed', at, tribePath, { seat, tribe }));
    };
    const person = ({ figure, path, tribePath, seat, ofAnyPeople, heroNamesPeople }: ScriptFigure) => {
      if ('species' in figure || ofAnyPeople) return;
      const hero = heroNamesPeople && namesOwnAsHero(figure.profession);
      ofPeople(path, tribePath, seat, figure.tribe, hero);
    };
    for (const [index, placed] of script.units.entries()) {
      const path = ['units', index];
      if (placed.kind === 'vehicle') ofPeople(path, [...path, 'tribe'], placed.seat, placed.tribe);
      const figure = unitFigure(placed, path);
      if (figure !== undefined) person(figure);
    }
    for (const [index, ban] of script.start.bans.entries()) {
      const path = ['start', 'bans', index];
      ofPeople(path, [...path, 'tribe'], ban.seat, ban.tribe);
    }
    forEachRuleLine(script, ({ path, line, fields }) => {
      lineFigures(line, fields, path).forEach(person);
      const seatField = fields.find((field) => SEAT_VALUES.has(field.value));
      for (const field of fields) {
        // The one tribe a line may leave out is that of the vehicle it makes.
        if (field.value !== 'tribe' || field.optional !== true || seatField === undefined) continue;
        const [seat, tribe] = [storedIn(line, seatField), storedIn(line, field)];
        ofPeople(
          path,
          [...path, field.name],
          typeof seat === 'number' || typeof seat === 'string' ? seat : undefined,
          typeof tribe === 'string' ? tribe : undefined,
        );
      }
    });
    for (const [index, computer] of script.computer.entries())
      computerFigures(computer, ['computer', index]).forEach(person);
    forEachRuleLine(script, ({ path, line, fields }) => {
      const building = fields.find((field) => field.value === 'building');
      const unnamed = building !== undefined && storedIn(line, building) === null;
      for (const field of fields) {
        // A building's set is filled with its house type: while both are empty, the type's field says so.
        if (unnamed && field.value === 'buildingSet' && storedIn(line, field) === null) continue;
        const target = LINE_TARGETS[field.value];
        filled([...path, field.name], storedIn(line, field), (value) => {
          if (target !== undefined && Array.isArray(value)) {
            for (const [at, id] of value.entries()) named([...path, field.name, at], target, String(id));
            return;
          }
          if (target === undefined || typeof value !== 'string') return;
          const untagged = untaggedKind(value);
          if (untagged === undefined) {
            if (!NAMED_FORMS.has(value)) named([...path, field.name], target, value, field.groups);
            return;
          }
          // The untagged of a kind stands where a group of that kind may.
          const kinds = target === 'group' ? (field.groups ?? []) : [target];
          if (!kinds.some((kind) => kind === untagged)) {
            const expected = kinds.join('|');
            refusals.push(
              refusal('references.wrongKind', at, [...path, field.name], {
                id: value,
                expected,
                found: untagged,
              }),
            );
          }
        });
      }
    });
    for (const [folderAt, folder] of script.folders.entries()) {
      for (const [ruleAt, rule] of folder.rules.entries()) {
        known(['folders', folderAt, 'rules', ruleAt, 'objective'], rule.objective, ids.texts);
        known(
          ['folders', folderAt, 'rules', ruleAt, 'objectiveCounter'],
          rule.objectiveCounter,
          ids.counters,
        );
      }
    }
    for (const list of ['counters', 'sharedCounters'] as const) {
      for (const [index, { option }] of (script[list] ?? []).entries()) {
        if (option === undefined) continue;
        known([list, index, 'option', 'title'], option.title, ids.texts);
        for (const [choice, { title }] of option.choices.entries())
          known([list, index, 'option', 'choices', choice, 'title'], title, ids.texts);
      }
    }
    const following = followingPlaces(script);
    forEachRuleLine(script, ({ path, line }) => {
      if (line.kind !== 'movePlace' || line.place === null || !following.has(line.place)) return;
      refusals.push(refusal('references.placeMoves', at, [...path, 'place'], { id: line.place }));
    });
    const moving = new Set([...following, ...movedPlaces(script)]);
    for (const [index, computer] of script.computer.entries()) {
      const conditions = new Set<string>(computer.conditions.map(conditionRef));
      for (const reference of computerReferences(computer)) {
        const path = ['computer', index, ...reference.path];
        if (reference.names === 'group') known(path, reference.value, ids.groups);
        else if (reference.names === 'signal') known(path, reference.value, ids.signals);
        else if (reference.names === 'condition')
          filled(path, reference.value, (ref) => {
            if (ref !== 'always' && ref !== 'never') known(path, ref, conditions);
          });
        else {
          const target = reference.names;
          filled(path, reference.value, (id) => {
            named(path, target, id);
            if (target === 'place' && moving.has(id))
              refusals.push(refusal('references.placeMoves', at, path, { id }));
          });
        }
      }
    }

    const pages: FindingDocument = { document: 'briefing', subMap };
    const group = (path: FindingPath, id: string, takes: readonly Group['kind'][]) => {
      const found = ids.groups.get(id);
      if (found === undefined) refusals.push(refusal('references.dangling', pages, path, { id }));
      else if (!takes.includes(found))
        refusals.push(refusal('references.wrongKind', pages, path, { id, expected: takes.join('|'), found }));
    };
    const view = (path: FindingPath, shows: PageView | { readonly kind: 'empty' }) => {
      if (shows.kind === 'person' || shows.kind === 'portrait')
        group([...path, 'group'], shows.group, PEOPLE);
    };
    for (const [pageAt, page] of briefing.pages.entries()) {
      if ('converted' in page) {
        for (const [language, blocks] of Object.entries(page.converted) as [string, ConvertedBlock[]][]) {
          for (const [blockAt, block] of blocks.entries()) {
            const path = ['pages', pageAt, 'converted', language, blockAt];
            if (block.kind === 'lookAtGroup') group([...path, 'group'], block.group, LOOKED_AT);
            if (block.kind !== 'views') continue;
            for (const [viewAt, shows] of block.views.entries()) view([...path, 'views', viewAt], shows);
          }
        }
        continue;
      }
      for (const [blockAt, block] of page.layout.entries()) {
        for (const { field, id } of blockTexts(block)) {
          if (ids.texts.has(id)) continue;
          const path = ['pages', pageAt, 'layout', blockAt, field];
          refusals.push(refusal('references.dangling', pages, path, { id }));
        }
        if (block.kind === 'view') view(['pages', pageAt, 'layout', blockAt, 'shows'], block.shows);
      }
    }
  }
  for (const loop of subMapLoopRefusals(starts)) refusals.push(loop);
  return refusals;
}

/** A place that names an asset, and the type of asset it takes. */
export interface AssetReference {
  readonly at: FindingDocument;
  readonly path: FindingPath;
  readonly id: string;
  readonly kind: AssetKind;
}

/** The documents that name assets: the meta document, its films naming their posters and subtitles
 *  too, and each scope's briefing and script. */
type AssetNamers = {
  readonly meta: Partial<Pick<MapDocuments['meta'], 'picture' | 'listing' | 'subMaps' | 'assets'>>;
};
type AssetScope = {
  readonly subMap: ValidatedScope['subMap'];
  readonly documents: Pick<ValidatedScope['documents'], 'briefing' | 'script'>;
};

/** The recording a music or sound choice names, if any. */
function recordingOf(choice: unknown): string | null {
  return typeof choice === 'object' &&
    choice !== null &&
    'recording' in choice &&
    typeof choice.recording === 'string'
    ? choice.recording
    : null;
}

/** Every asset the map names: its menu picture and the recordings its music and its sub-maps' music
 *  play, each film's poster and subtitles, the pictures, films and recordings of its pages, and the
 *  recordings and films its rule lines play. A film's poster and subtitles are named while the map
 *  lists the film, whether or not anything plays it. */
export function assetReferences(map: AssetNamers, scopes: readonly AssetScope[]): AssetReference[] {
  const references: AssetReference[] = [];
  const meta: FindingDocument = { document: 'meta', subMap: null };
  if (map.meta.picture !== undefined) {
    references.push({ at: meta, path: ['picture'], id: map.meta.picture, kind: PICTURE });
  }
  const listed = recordingOf(map.meta.listing?.music);
  if (listed !== null) references.push({ at: meta, path: ['listing', 'music'], id: listed, kind: RECORDING });
  for (const [at, subMap] of (map.meta.subMaps ?? []).entries()) {
    const id = recordingOf(subMap.music);
    if (id !== null) references.push({ at: meta, path: ['subMaps', at, 'music'], id, kind: RECORDING });
  }
  for (const [at, film] of (map.meta.assets ?? []).entries()) {
    if (film.type !== 'video/webm') continue;
    references.push({ at: meta, path: ['assets', at, 'poster'], id: film.poster, kind: PICTURE });
    for (const [language, id] of Object.entries(film.subtitles ?? {})) {
      if (id !== undefined)
        references.push({ at: meta, path: ['assets', at, 'subtitles', language], id, kind: SUBTITLES });
    }
  }
  for (const { subMap, documents } of scopes) {
    const at: FindingDocument = { document: 'briefing', subMap };
    for (const [pageAt, page] of documents.briefing.pages.entries()) {
      const path = ['pages', pageAt];
      if ('layout' in page) {
        for (const [blockAt, block] of page.layout.entries()) {
          if (block.kind === 'picture' || block.kind === 'film') {
            references.push({
              at,
              path: [...path, 'layout', blockAt, 'asset'],
              id: block.asset,
              kind: block.kind === 'picture' ? PICTURE : FILM,
            });
          } else if (block.kind === 'voice') {
            for (const [language, id] of Object.entries(block.assets)) {
              if (id === undefined) continue;
              references.push({
                at,
                path: [...path, 'layout', blockAt, 'assets', language],
                id,
                kind: RECORDING,
              });
            }
          }
        }
        continue;
      }
      for (const [language, blocks] of Object.entries(page.converted) as [string, ConvertedBlock[]][]) {
        for (const [blockAt, block] of blocks.entries()) {
          const blockPath = [...path, 'converted', language, blockAt, 'asset'];
          if (block.kind === 'picture')
            references.push({ at, path: blockPath, id: block.asset, kind: PICTURE });
          if (block.kind === 'voice' && block.asset !== undefined)
            references.push({ at, path: blockPath, id: block.asset, kind: RECORDING });
        }
      }
    }
  }
  for (const { subMap, documents } of scopes) {
    const script: FindingDocument = { document: 'script', subMap };
    forEachRuleLine(documents.script, ({ path, line, fields }) => {
      for (const field of fields) {
        const value = storedIn(line, field);
        const film = field.value === 'mapFilm';
        const id = film
          ? value
          : field.value === 'sound' || field.value === 'music'
            ? recordingOf(value)
            : null;
        if (typeof id !== 'string') continue;
        references.push({ at: script, path: [...path, field.name], id, kind: film ? FILM : RECORDING });
      }
    });
  }
  return references;
}

/** A unit's group, a person's home and work, the vehicle he crews, and the family links. */
function unitReferences(
  script: ScriptDocument,
  unit: (path: FindingPath, id: string, kind: Unit['kind']) => void,
  group: (path: FindingPath, id: string | undefined, kind: Group['kind']) => void,
): void {
  for (const [index, placed] of script.units.entries()) {
    const path = ['units', index];
    const joins = UNIT_GROUPS[placed.kind];
    if (placed.kind !== 'signpost' && joins !== undefined) group([...path, 'group'], placed.group, joins);
    if (placed.kind !== 'person') continue;
    if (placed.home !== undefined) unit([...path, 'home'], placed.home, 'building');
    if (placed.work !== undefined) unit([...path, 'work'], placed.work, 'building');
    if (placed.crews !== undefined) unit([...path, 'crews', 'vehicle'], placed.crews.vehicle, 'vehicle');
  }
  for (const [index, family] of script.families.entries()) {
    const path = ['families', index];
    if (family.kind === 'couple') {
      unit([...path, 'woman'], family.woman, 'person');
      unit([...path, 'man'], family.man, 'person');
    } else {
      unit([...path, 'child'], family.child, 'person');
      unit([...path, 'mother'], family.mother, 'person');
    }
  }
}
