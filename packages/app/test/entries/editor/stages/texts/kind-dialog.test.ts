import type { MetaDocument, ScriptDocument } from '@open-northland/data/map-format';
import { openMapModel } from '@open-northland/editor/model';
import { changeKind } from '@open-northland/editor/texts';
import { beforeAll, describe, expect, it } from 'vitest';
import { textsFixture } from '../../../../../../editor/test/fixtures/texts.js';
import { kindChangeLines } from '../../../../../src/entries/editor/stages/texts/kind-dialog.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});

const ROOM = ['human', 'computer', 'none'] as const;
const LABEL = (choice: string): string => choice;

/** The texts fixture as a skirmish of two seats the room chooses, a goal table ending on wood, a row
 *  no rule takes over, and the room's colours locked. */
function skirmish() {
  const { map } = textsFixture();
  const script: ScriptDocument = {
    ...map.main.script,
    seats: map.main.script.seats.map((entry) => ({ ...entry, type: 'computer' as const })),
    lobby: {
      offers: map.main.script.seats.map((entry) => ({ seat: entry.seat, allowed: [...ROOM] })),
      hidden: [],
      fixedColours: true,
      unparsed: [],
    },
    goals: [{ kind: 'goods', goods: [{ good: 'wood', amount: 300 }] }, { kind: 'wonByMission' }],
  };
  const meta: MetaDocument = { ...map.meta, kind: 'skirmish', ending: { choice: 'goods' } };
  return openMapModel({ ...map, meta, main: { ...map.main, script } });
}

describe('what „Zmienić rodzaj mapy” says', () => {
  it('lists what a scenario takes away and turns over, then what stays with the map’s counts', () => {
    const model = skirmish();
    const change = changeKind(model.meta, model.main.script, 'scenario', LABEL);
    const lines = kindChangeLines(change, model, words);
    expect(lines.changes).toEqual([
      'Mapa znika z listy „Multiplayer” i zostaje na liście „Wolna gra”. Pokój jej nie otworzy.',
      'Znikają ustawienia pokoju i tabela celów.',
      'Znikają też „Kolory z mapy”.',
      '1 wiersz tabeli celów znika, bo żadna reguła go nie przejmuje.',
      expect.stringMatching(/^Sterowanie „Człowiek” dostaje: gracz 0 \(/),
      expect.stringMatching(/^Sterowanie „Komputer” dostaje: gracz 1 \(/),
      'Pojawia się tabela stosunków, ustawiona tak, jak dają drużyny: 2 stosunki stają się wrogie.',
      'Koniec gry zapisze się jako reguła w nowym folderze „goods”.',
    ]);
    expect(lines.stays[0]).toMatch(/reguły \(\d+\), teksty, odprawy \(\d+\) i pliki \(\d+\)\.$/);
  });
});
