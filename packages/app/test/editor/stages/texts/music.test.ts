import { MAP_MUSIC_NAMES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { musicLabel } from '../../../../src/editor/stages/texts/music.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

describe('the music picker', () => {
  it('names every piece in words, each one apart from the rest', async () => {
    const words = (await loadEditorMessages('pol')).texts.map.musicPieces;
    const labels = MAP_MUSIC_NAMES.map((piece) => musicLabel(piece, words));
    expect(new Set(labels).size).toBe(MAP_MUSIC_NAMES.length);
    expect([musicLabel('missionViking1', words), musicLabel('addonMissionNordland', words)]).toEqual([
      'Wikingowie: misja 1',
      'Nordland: misja dodatku',
    ]);
  });
});
