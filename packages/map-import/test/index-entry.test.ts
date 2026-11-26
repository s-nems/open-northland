import { MapsIndex } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { convertMapFolder } from '../src/convert.js';
import { MapImportError } from '../src/errors.js';
import { treeOf } from './support/folder.js';
import { CONVERSION_VIEW, mapDat, TABLES } from './support/maps.js';
import { testOpus } from './support/opus.js';

/** A multiplayer map of two seats at war: a named viking seat for a person, and a frank seat the
 *  lobby offers a person or the machine. */
const ARENA = {
  'map.dat': mapDat(),
  'player.inc':
    '[playerdata]\nplayer 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
    'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\ndiplomacy 0 1 3\n' +
    '[playermisc]\nnametribe 0 2\n' +
    '[multiplayer]\nplayeroption 1 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI\nplayerfixcolors 1\n',
  'misc.inc': '[misc_maptype]\nmaptype 4\nmapmultiplayeronly\n',
  'text/pol/strings.ini': '[text]\nstring "Arena"\nstring "Dwóch na dwóch."\nstring "Ragnar"\n',
};
const OPTIONS = { tables: TABLES, opus: testOpus, provenance: 'mod', rootName: 'arena' } as const;

describe('mapsIndexEntry', () => {
  it("lists a converted map off its documents, its seats as the game's lobby reads them", async () => {
    const { index } = await convertMapFolder(treeOf(ARENA), '', OPTIONS);
    const seat = { hidden: false, aiAllowed: true, hasComputerControl: true };
    expect(index).toEqual({
      id: 'arena',
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      provenance: { kind: 'mod', folder: 'arena' },
      name: { pol: 'Arena' },
      description: { pol: 'Dwóch na dwóch.' },
      minimap: false,
      players: [
        { player: 0, type: 'human', tribeId: 1, colorId: 0, name: { pol: 'Ragnar' } },
        { player: 1, type: 'ai', tribeId: 2, colorId: 1 },
      ].map((row, at) => ({ ...row, ...seat, claimable: true, noneAllowed: at === 0 })),
      relations: [{ a: 0, b: 1, stance: 'enemy' }],
      fixedColors: true,
      mapTypes: [4],
      multiplayerOnly: true,
    });
    expect(MapsIndex.parse([index])).toEqual([index]);
  });

  it('refuses a map whose script the content cannot lower, as the game would', async () => {
    const lowering = { ...CONVERSION_VIEW.joins, tribes: [] };
    const converting = convertMapFolder(treeOf(ARENA), '', { ...OPTIONS, tables: { ...TABLES, lowering } });
    await expect(converting).rejects.toThrow(MapImportError);
    await expect(converting).rejects.toMatchObject({ kind: 'decode-failed' });
  });
});
