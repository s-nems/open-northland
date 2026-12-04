import { describe, expect, it } from 'vitest';
import {
  folderNameBudget,
  freeFolderName,
  MAX_FOLDER_NAME_CHARS,
  MAX_PATH_CHARS,
  namedFrom,
} from '../../../src/maps/folders/naming.js';

const MAP_ID = '0b5f3c1e-2d4a-4c6b-8e9f-1a2b3c4d5e6f';
/** The longest path inside a map's folder: `Versions/` and a named version of the longest title and
 *  label, one space between, the room of ` (99)` and `.zip`. */
const LONGEST_INSIDE = 'Versions/'.length + 60 + 1 + 60 + ' (99)'.length + '.zip'.length;

describe("an author's map folder name", () => {
  it('takes the title as a file name, the map id where the title leaves none', () => {
    expect(freeFolderName('Wielka Kolonizacja', MAP_ID, MAX_FOLDER_NAME_CHARS, [])).toBe(
      'Wielka Kolonizacja',
    );
    expect(freeFolderName('Wyspa: <nowa>?', MAP_ID, MAX_FOLDER_NAME_CHARS, [])).toBe('Wyspa nowa');
    expect(freeFolderName('CON', MAP_ID, MAX_FOLDER_NAME_CHARS, [])).not.toBe('CON');
    expect(freeFolderName('...', MAP_ID, MAX_FOLDER_NAME_CHARS, [])).toBe(MAP_ID);
    expect(freeFolderName(null, MAP_ID, MAX_FOLDER_NAME_CHARS, [])).toBe(MAP_ID);
  });

  it('numbers a name another entry holds, case and Unicode forms folded', () => {
    const taken = ['wielka kolonizacja', 'WIELKA KOLONIZACJA (2)', 'Mapa od kolegi.zip'];
    expect(freeFolderName('Wielka Kolonizacja', MAP_ID, MAX_FOLDER_NAME_CHARS, taken)).toBe(
      'Wielka Kolonizacja (3)',
    );
    expect(freeFolderName('Z\u0307ółw', MAP_ID, MAX_FOLDER_NAME_CHARS, ['Żółw'])).toBe('Żółw (2)');
  });

  it('cuts a title to the room the path leaves, its copy number kept', () => {
    const long = 'a'.repeat(80);
    expect(freeFolderName(long, MAP_ID, 20, [])).toBe('a'.repeat(20));
    expect(freeFolderName(long, MAP_ID, 20, ['a'.repeat(20)])).toBe(`${'a'.repeat(16)} (2)`);
    // A character outside the basic plane takes two units: none is cut in half.
    expect(freeFolderName('🏰'.repeat(20), MAP_ID, 5, [])).toBe('🏰🏰');
  });

  it('keeps the longest version path within the limit, refusing a maps folder too deep for any name', () => {
    expect(folderNameBudget('C:\\Users\\a\\AppData\\Roaming\\OpenNorthland\\Maps', MAP_ID)).toBe(
      MAX_FOLDER_NAME_CHARS,
    );
    const deep = 'x'.repeat(100);
    const budget = folderNameBudget(deep, MAP_ID);
    expect(deep.length + 1 + budget + 1 + LONGEST_INSIDE).toBe(MAX_PATH_CHARS);
    expect(folderNameBudget('x'.repeat(MAX_PATH_CHARS - 2 - LONGEST_INSIDE), MAP_ID)).toBe(0);
    expect(freeFolderName('Mapa', MAP_ID, 0, [])).toBeNull();
  });

  it('tells a name made from the title, a copy number among it, from one a person gave', () => {
    expect(namedFrom('Mapa', 'Mapa', MAP_ID, MAX_FOLDER_NAME_CHARS)).toBe(true);
    expect(namedFrom('Mapa (2)', 'Mapa', MAP_ID, MAX_FOLDER_NAME_CHARS)).toBe(true);
    expect(namedFrom(MAP_ID, null, MAP_ID, MAX_FOLDER_NAME_CHARS)).toBe(true);
    expect(namedFrom('Moja kampania', 'Mapa', MAP_ID, MAX_FOLDER_NAME_CHARS)).toBe(false);
    expect(namedFrom('Mapa', 'Nowa mapa', MAP_ID, MAX_FOLDER_NAME_CHARS)).toBe(false);
  });
});
