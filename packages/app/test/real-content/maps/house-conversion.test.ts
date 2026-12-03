import { existsSync, readFileSync } from 'node:fs';
import {
  type AuthoredJoinRows,
  type BuildingLookRows,
  buildingLooks,
  contentJoins,
  decodeOriginalResult,
  type ResolvedBuilding,
} from '@open-northland/data';
import { decodeCifStringArray } from '@open-northland/formats/cif';
import {
  cifLinesToSections,
  extractMapScript,
  extractStaticObjects,
  parseIniSections,
  type RuleSection,
} from '@open-northland/formats/ini';
import { LEGACY_SPELLINGS, MAP_CIF_FILE } from '@open-northland/map-import';
import { describe, expect, it } from 'vitest';
import { hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';
import { realLoweredScript } from '../real-map-world.js';
import { packRoot, sourceFile, sourceFolders } from './source-files.js';

/**
 * A converted map's houses against its original script in the data pack, read here a second way: a
 * `sethouse` row and a `SetHouse` line join the first record bearing their name at their level, and
 * the served document's building resolves through its look. Both must give the game the same house.
 * Skips without the pack (`packRoot`).
 */

const dataRoot = packRoot();

/** Reading every original script and lowering every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;

/** What the world build takes of a house: its type, the record that draws it and that record's tribe
 *  and level, with the bodies it draws. */
type House = Pick<ResolvedBuilding, 'typeId' | 'tribeId' | 'editName' | 'level'> & {
  readonly graphics: ResolvedBuilding['graphics'];
};

const at = ({ hx, hy }: { readonly hx: number; readonly hy: number }): string => `${hx},${hy}`;

/** The plaintext files of an original map folder that place its units, and those that hold its rules,
 *  each in the order the game reads them (docs/formats/MAP-FOLDER.md). */
const STATIC_OBJECT_FILES = ['staticobjects.inc', 'map.ini'];
const SCRIPT_FILES = ['player.inc', 'mission.inc', 'ai.inc', 'misc.inc', 'map.ini'];
/** The code page of a script file that is not UTF-8. */
const SCRIPT_FILE_ENCODING = 'windows-1250';

function plaintextSections(file: string): RuleSection[] {
  const bytes = readFileSync(file);
  try {
    return parseIniSections(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return parseIniSections(new TextDecoder(SCRIPT_FILE_ENCODING).decode(bytes));
  }
}

/** The `sethouse` rows and the `SetHouse` lines of the original script of the map converted from
 *  `folder`: of its `map.cif` where that holds them, else of its plaintext files. */
function originalScript(root: string, folder: string) {
  const present = (names: readonly string[]) =>
    names.flatMap((name) => sourceFile(root, folder, name) ?? []).map(plaintextSections);
  const cifFile = sourceFile(root, folder, MAP_CIF_FILE);
  const cif =
    cifFile === undefined ? undefined : cifLinesToSections(decodeCifStringArray(readFileSync(cifFile)).lines);
  const placed =
    (cif === undefined ? undefined : extractStaticObjects(cif)) ??
    present(STATIC_OBJECT_FILES)
      .map((sections) => extractStaticObjects(sections))
      .find((objects) => objects !== undefined);
  const script =
    (cif === undefined ? undefined : extractMapScript(cif, { file: folder })) ??
    extractMapScript(present(SCRIPT_FILES).flat(), { file: folder });
  return { houses: placed?.buildings ?? [], rules: script?.missions ?? [] };
}

/** The houses an original script stands, by where: the placed ones by node, the scripted ones by seat,
 *  node and group. A name no record bears is left out, as the game leaves the house out. */
function originalHouses(root: string, folder: string, rows: AuthoredJoinRows) {
  const joins = contentJoins(rows, LEGACY_SPELLINGS);
  const joined = (name: string, level: number): House | undefined => {
    const hit = joins.buildingBob(name, level);
    if (hit === undefined) return undefined;
    const { typeId, tribeId, editName, graphics } = hit;
    return { typeId, tribeId, editName, graphics, level };
  };
  const { houses, rules } = originalScript(root, folder);
  const placed = new Map<string, House>();
  for (const row of houses) {
    const house = joined(row.name, row.level);
    // A later house on a taken node is left out.
    if (house !== undefined && !placed.has(at(row))) placed.set(at(row), house);
  }
  const scripted = new Map<string, House[]>();
  for (const { results } of rules) {
    for (const line of results) {
      const result = decodeOriginalResult(line);
      if (result.opcode !== 'SetHouse' || typeof result.houseName !== 'string') continue;
      const house = joined(result.houseName, result.level);
      if (house === undefined) continue;
      const key = `${result.player} ${at(result.point)} ${result.objectId}`;
      scripted.set(key, [...(scripted.get(key) ?? []), house]);
    }
  }
  return { placed, scripted };
}

describe.runIf(hasRealIr() && existsSync(mapsDir()) && dataRoot !== undefined)(
  "houses of the content maps against the original's scripts",
  () => {
    it(
      "stand as the record the original's name and level join, placed and scripted alike",
      () => {
        const rows = rawIrUnderTest() as AuthoredJoinRows & BuildingLookRows;
        const looks = buildingLooks(rows);
        const resolved = (identity: Parameters<typeof looks.resolve>[0]): House | string => {
          const look = looks.resolve(identity);
          if ('miss' in look) return look.miss;
          const { typeId, tribeId, editName, graphics, level } = look;
          return { typeId, tribeId, editName, graphics, level };
        };
        const stems = mapIds();
        const folders = sourceFolders(stems);
        let compared = 0;
        for (const stem of stems) {
          const lowered = realLoweredScript(stem);
          const folder = folders.get(stem);
          if (lowered === null || folder === undefined) continue;
          const lines = lowered.script.missions.flatMap(({ results }) =>
            results.flatMap((result) => (result.opcode === 'SetHouse' ? [result] : [])),
          );
          if (lowered.entities.buildings.length + lines.length === 0) continue;
          const original = originalHouses(dataRoot ?? '', folder, rows);
          for (const building of lowered.entities.buildings) {
            expect(resolved(building), `${stem} ${at(building)}`).toEqual(original.placed.get(at(building)));
            compared++;
          }
          for (const line of lines) {
            if (typeof line.houseName !== 'object' || line.houseName.ref !== 'look') continue;
            const house = resolved(line.houseName);
            const where = `${line.player} ${at(line.point)} ${line.objectId}`;
            expect(original.scripted.get(where) ?? [], `${stem} ${where}`).toContainEqual(house);
            expect(house, `${stem} ${where}`).toMatchObject({ level: line.level });
            compared++;
          }
        }
        expect(compared).toBeGreaterThan(0);
      },
      CORPUS_TIMEOUT_MS,
    );
  },
);
