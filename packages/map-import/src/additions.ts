import {
  assertMapModulesFitMap,
  KEEP_GROUP_NUMBER,
  MAP_ADDITIONS_FILE,
  type MapAddedPerson,
  MapAdditionsFile,
  type MapCells,
  type MapMeta,
  type MapScript,
  mapHoldsNode,
  mapModulesStringIds,
  type OriginalGame,
} from '@open-northland/data';
import {
  clipText,
  GROUP_ID_PREFIXES,
  type Group,
  type GroupId,
  idNumber,
  maskNames,
  PERSON_TRAITS,
  type PeopleGroupId,
  ScriptDocument,
  seatTribes,
  type UnitId,
} from '@open-northland/map-format';
import { errorMessage, MapImportError } from './errors.js';
import { DEFAULT_ROOT_NAME, type MapFolder, mapFolderOf } from './folder.js';
import { mapIdFromFolderName } from './folders.js';
import { type MapStringTables, mapTextOf } from './meta.js';
import type { LiftedScript } from './script/lift.js';
import type { NameTable, ScriptNames } from './script/names.js';
import { Unstorable } from './script/report.js';
import { personFields } from './script/units.js';
import { textIdOf } from './script/values.js';
import type { MapDatTerrainFile } from './terrain/index.js';
import { applyMapObjectEdits } from './terrain/object-edits.js';
import type { MapTree } from './tree.js';

/** The most refused fields a refusal of the file names, and the most characters it shows of each,
 *  so a hostile file cannot fill the message with its own input. */
const MAX_SHOWN_ISSUES = 8;
const MAX_ISSUE_CHARS = 200;

/** `text` cut to {@link MAX_ISSUE_CHARS}, saying it was. */
function shown(text: string): string {
  return text.length <= MAX_ISSUE_CHARS ? text : `${clipText(text, MAX_ISSUE_CHARS)}…`;
}

/**
 * The folder's `opennorthland.json`, or undefined when it holds none. A file that is not this
 * version's document fails the map with `decode-failed`, naming each field it refuses and why: a mode
 * converted without its rules would be another map under the same name.
 */
export function readMapAdditions(folder: MapFolder): MapAdditionsFile | undefined {
  const bytes = folder.read([MAP_ADDITIONS_FILE]);
  if (bytes === undefined) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (err) {
    throw refusal(folder, shown(errorMessage(err)));
  }
  const parsed = MapAdditionsFile.safeParse(json);
  if (parsed.success) return parsed.data;
  const { issues } = parsed.error;
  const named = issues
    .slice(0, MAX_SHOWN_ISSUES)
    .map(({ path, message }) => shown(path.length === 0 ? message : `${path.join('.')}: ${message}`));
  const more = issues.length - named.length;
  throw refusal(folder, [...named, ...(more > 0 ? [`${more} more`] : [])].join('; '));
}

/** The original game the `opennorthland.json` of folder `key` names; refuses a bad file as
 *  {@link readMapAdditions} does. */
export function mapAdditionsGame(tree: MapTree, key: string): OriginalGame | undefined {
  return readMapAdditions(mapFolderOf(tree, key, DEFAULT_ROOT_NAME, () => {}))?.game;
}

/** The meta fields the file adds: the mode with its texts resolved and its map named by id, the
 *  original game, the author and the room defaults. Throws `decode-failed` on a mode text the map's string tables lack. */
export function additionsMeta(
  folder: MapFolder,
  additions: MapAdditionsFile,
  tables: MapStringTables,
): Pick<MapMeta, 'mode' | 'game' | 'author' | 'roomDefaults'> {
  const { mode, game, author, roomDefaults } = additions;
  const text = (id: number) => {
    const found = mapTextOf(tables, id);
    if (found === undefined) throw refusal(folder, `the map's string tables lack string ${id}`);
    return found;
  };
  const of = mode?.of === undefined ? undefined : mapIdFromFolderName(mode.of);
  if (of === '') throw refusal(folder, `mode.of names no map folder: ${JSON.stringify(mode?.of)}`);
  return {
    ...(mode === undefined
      ? {}
      : {
          mode: {
            ...(of === undefined ? {} : { of }),
            name: text(mode.name),
            ...(mode.detail === undefined ? {} : { detail: text(mode.detail) }),
          },
        }),
    ...(game === undefined ? {} : { game }),
    ...(author === undefined ? {} : { author }),
    ...(roomDefaults === undefined ? {} : { roomDefaults }),
  };
}

/**
 * The script with the file's modules. Throws `decode-failed` when they do not fit the map: no script
 * to run over, a point off the map, a seat the roster lacks, or a string no table of the map carries.
 * Content names are checked where the content is known, at world assembly.
 */
export function scriptWithModules(
  folder: MapFolder,
  additions: MapAdditionsFile,
  script: MapScript | undefined,
  size: MapCells,
  tables: MapStringTables,
): MapScript | undefined {
  const { modules } = additions;
  if (modules === undefined) return script;
  if (script === undefined) throw refusal(folder, 'its modules need the map script, which did not decode');
  try {
    assertMapModulesFitMap(modules, size, {
      seats: new Set(script.players.map((row) => row.player)),
      names: null,
    });
  } catch (err) {
    throw refusal(folder, errorMessage(err));
  }
  for (const id of mapModulesStringIds(modules)) {
    if (mapTextOf(tables, id) === undefined)
      throw refusal(folder, `the map's string tables lack string ${id}`);
  }
  return { ...script, modules };
}

type Unit = ScriptDocument['units'][number];

/**
 * The lifted script with the file's people placed after its own units, each as the person or monster
 * the document names his tribe and job by, each counted among the report's placements of the source. A
 * named one stands alone in a people group numbered past every people group the script names, since a
 * people group's number is what names a placed person in the game. Throws `decode-failed` for a person
 * off the map, of a seat the roster lacks, of a name its string tables lack, naming a tribe, job or
 * good the content lacks or a job his tribe does not offer, or a monster that holds equipment.
 */
export function scriptWithPeople(
  folder: MapFolder,
  additions: MapAdditionsFile,
  lifted: LiftedScript,
  size: MapCells,
  tables: MapStringTables,
  names: ScriptNames,
): LiftedScript {
  const { people } = additions;
  if (people === undefined) return lifted;
  const { document } = lifted;
  const seats = new Set(document.seats.map((row) => row.seat));
  const seatTribe = seatTribes(document);
  const peopleNumbers = document.groups.flatMap((group) =>
    group.kind === 'people' ? [idNumber(group.id)] : [],
  );
  let number = Math.max(0, ...peopleNumbers);
  const units: Unit[] = [...document.units];
  const groups: Group[] = [...document.groups];
  const texts = new Set(lifted.texts);
  const unitId = (): UnitId => freshUnitId(units);
  for (const [at, person] of people.entries()) {
    const where = `people.${at}`;
    const { hx, hy, seat, name } = person;
    if (!mapHoldsNode(size, hx, hy)) throw refusal(folder, `${where} at (${hx}, ${hy}) lies off the map`);
    if (!seats.has(seat)) throw refusal(folder, `${where}: the map has no seat ${seat}`);
    for (const [table, slug, field] of namedRecords(person))
      if (!faithful(names[table], slug))
        throw refusal(folder, `${where}.${field}: the content lacks ${slug}`);
    let group: GroupId | undefined;
    if (name !== undefined) {
      if (mapTextOf(tables, name) === undefined)
        throw refusal(folder, `${where}.name: the map's string tables lack string ${name}`);
      const text = textIdOf(name);
      if (text === undefined) throw refusal(folder, `${where}.name: string ${name} has no text id`);
      number++;
      if (number === KEEP_GROUP_NUMBER) number++;
      const id: PeopleGroupId = `${GROUP_ID_PREFIXES.people}${number}`;
      group = id;
      groups.push({ id, kind: 'people', name: text });
      texts.add(text);
    }
    const figure = names.people.named({ tribe: person.tribe, job: person.job }, seatTribe(seat));
    if ('miss' in figure)
      throw refusal(folder, `${where}: ${person.tribe} has no ${person.job} (${figure.miss})`);
    const details = {
      ...(group === undefined ? {} : { group }),
      ...(person.behaviour === undefined ? {} : { behavior: maskNames(PERSON_TRAITS, person.behaviour) }),
      ...(person.hitpoints === undefined ? {} : { hitpoints: person.hitpoints }),
      ...(person.scalePct === undefined ? {} : { scalePct: person.scalePct }),
    };
    if ('species' in figure) {
      if (person.equipment !== undefined)
        throw refusal(folder, `${where}.equipment: a ${figure.species} holds none`);
      units.push({ id: unitId(), kind: 'monster', hx, hy, seat, species: figure.species, ...details });
      continue;
    }
    const { weapon, ...who } = personFields(figure);
    const equipment = { ...(weapon === undefined ? {} : { weapon }), ...person.equipment };
    units.push({
      id: unitId(),
      kind: 'person',
      hx,
      hy,
      seat,
      ...who,
      ...details,
      ...(Object.keys(equipment).length === 0 ? {} : { equipment }),
    });
  }
  const parsed = ScriptDocument.safeParse({ ...document, units, groups });
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw refusal(folder, `people: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  }
  const report = { ...lifted.report, sourceUnits: lifted.report.sourceUnits + people.length };
  return { ...lifted, document: parsed.data, texts, report };
}

type NamedTable = 'placedTribe' | 'job' | 'good';

/** The records a person names, each with the table that joins it and its field. */
function namedRecords(person: MapAddedPerson): [NamedTable, string, string][] {
  const { armor, boots, tool, misc = [] } = person.equipment ?? {};
  const slots: [string, string | undefined][] = [
    ['armor', armor],
    ['boots', boots],
    ['tool', tool],
    ...misc.map((good, at): [string, string] => [`misc.${at}`, good]),
  ];
  return [
    ['placedTribe', person.tribe, 'tribe'],
    ['job', person.job, 'job'],
    ...slots.flatMap(([slot, good]): [NamedTable, string, string][] =>
      good === undefined ? [] : [['good', good, `equipment.${slot}`]],
    ),
  ];
}

/** Whether `slug` names a record of `table` by that very slug; a name joining no slug is no record. */
function faithful(table: NameTable, slug: string): boolean {
  try {
    return table.named(slug)?.slug === slug;
  } catch (error) {
    if (error instanceof Unstorable) return false;
    throw error;
  }
}

/** A unit id none of `units` holds, counting up from one past their number. */
function freshUnitId(units: readonly { readonly id: string }[]): UnitId {
  const taken = new Set(units.map((unit) => unit.id));
  let n = units.length + 1;
  while (taken.has(`u${n}`)) n++;
  return `u${n}`;
}

/** The terrain with the file's landscape object edits. Throws `decode-failed` on an edit that does not
 *  fit what `map.dat` places. */
export function terrainWithObjectEdits(
  folder: MapFolder,
  additions: MapAdditionsFile,
  terrain: MapDatTerrainFile,
): MapDatTerrainFile {
  if (additions.objects === undefined) return terrain;
  const objects = applyMapObjectEdits(additions.objects, terrain, (why) => {
    throw refusal(folder, why);
  });
  return objects === undefined ? terrain : { ...terrain, objects };
}

function refusal(folder: MapFolder, why: string): MapImportError {
  return new MapImportError('decode-failed', `${folder.path}/${MAP_ADDITIONS_FILE}: ${why}`);
}
