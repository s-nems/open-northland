import { openMapModel } from '@open-northland/editor/model';
import { changeKind } from '@open-northland/editor/texts';
import type { ScriptDocument } from '@open-northland/map-format';
import { beforeAll, describe, expect, it } from 'vitest';
import { textsFixture } from '../../../../editor/test/fixtures/texts.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/index.js';
import { kindChangeLines } from '../../../src/stages/texts/kind-dialog.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});

const ROOM = ['human', 'computer', 'none'] as const;
const LABEL = (choice: string) => ({ folder: choice, group: (seat: number) => `Główny budynek ${seat}` });

/** The texts fixture as a skirmish of two seats the room chooses, a goal table ending on wood, a row
 *  no rule takes over, and the room's colours locked. */
function skirmish() {
  const { map } = textsFixture();
  const script: ScriptDocument = {
    ...map.main.script,
    seats: map.main.script.seats.map((entry) => ({ ...entry, control: 'computer' as const })),
    lobby: {
      offers: map.main.script.seats.map((entry) => ({ seat: entry.seat, allowed: [...ROOM] })),
      hidden: [],
      fixedColors: true,
    },
    victory: [{ kind: 'goods', goods: [{ good: 'wood', amount: 300 }] }, { kind: 'wonByRule' }],
  };
  const model = openMapModel({ ...map, main: { ...map.main, script } });
  model.setEditor({ ...model.editor, kind: 'skirmish', ending: { choice: 'goods' } }, []);
  return model;
}

describe('what „Zmienić rodzaj mapy” says', () => {
  it('lists what a scenario takes away and turns over, then what stays with the map’s counts', () => {
    const model = skirmish();
    const change = changeKind(model.meta, model.editor, model.main.script, 'scenario', LABEL);
    const lines = kindChangeLines(change, model, words);
    expect(lines.changes).toEqual([
      'Mapa znika z listy „Multiplayer” i zostaje na liście „Wolna gra”. Pokój jej nie otworzy.',
      'Znikają ustawienia pokoju i tabela celów.',
      'Znikają też „Kolory z mapy”.',
      '1 wiersz tabeli celów znika, bo żadna reguła go nie przejmuje.',
      expect.stringMatching(/^Sterowanie „Człowiek” dostaje: gracz 0 \(/),
      expect.stringMatching(/^Sterowanie „Komputer” dostaje: gracz 1 \(/),
      'Powrót do rodzaju „Potyczka” tym przyciskiem, a nie przez Cofnij, zostawi tych graczy przy sterowaniu komputera.',
      'Pojawia się tabela stosunków, ustawiona tak, jak dają drużyny: 2 stosunki stają się wrogie.',
      'Koniec gry zapisze się jako reguła w nowym folderze „goods”.',
    ]);
    expect(lines.stays[0]).toMatch(/reguły \(\d+\), teksty, odprawy \(\d+\) i pliki \(\d+\)\.$/);
  });

  it('says a seat keeps its plan, and that an ending lost its numbers', () => {
    const model = skirmish();
    const { script } = model.main;
    const plan = {
      seat: 1,
      conditions: [{ id: 'c1' as const, kind: 'always' as const }],
      tasks: [],
    };
    // No goal row holds the goods ending's numbers any more.
    const { meta, editor } = model;
    const changed = changeKind(meta, editor, { ...script, computer: [plan], victory: [] }, 'scenario', LABEL);
    const lines = kindChangeLines(changed, model, words).changes;
    expect(lines).toContainEqual(
      expect.stringMatching(/^Sterowanie „AI mapy” dostaje: gracz 1 \(.*\) \(ma plan komputera\)\.$/),
    );
    expect(lines).toContain(
      'Jak kończy się gra: „Towary” staje się „Pokonanie rywali”, bo nic nie trzyma już jej liczb.',
    );
  });
});
