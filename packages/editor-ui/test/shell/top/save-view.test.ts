import { beforeAll, describe, expect, it } from 'vitest';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/index.js';
import type { CopyOf } from '../../../src/save/open.js';
import type { SaveFailure } from '../../../src/save/protocol.js';
import { saveView } from '../../../src/shell/top/save-view.js';

const MIB = 1024 * 1024;
const TAG = 'pl-PL';
/** A save of the same day as `NOW`, and one of a day before. */
const NOW = new Date(2026, 10, 25, 18, 0);
const TODAY = new Date(2026, 10, 25, 14, 32).toISOString();

let words: EditorMessages['shell']['save'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).shell.save;
});

type ViewedSaver = Parameters<typeof saveView>[0];
const view = (
  state: Omit<ViewedSaver, 'unsavedSteps'> & Partial<Pick<ViewedSaver, 'unsavedSteps'>>,
  copyOf: CopyOf = 'map',
) => saveView({ unsavedSteps: null, ...state }, copyOf, words, TAG, true, NOW);
const failed = (failure: SaveFailure, savedAt: string | null = TODAY, unsavedSteps: number | null = null) =>
  view({ status: 'failed', stored: savedAt !== null, failure, savedAt, unsavedSteps });

describe('the save state as the author reads it', () => {
  it('offers a map saved elsewhere only ways out that write over nothing', () => {
    const changed = failed({ kind: 'changed' });
    expect(changed.actions).toEqual(['saveAsNew', 'openStored']);
    expect(changed.lines).toEqual([
      'Tę mapę zapisano w międzyczasie w innym oknie: w „Moich mapach” jest teraz tamta wersja. Żeby jej nie nadpisać, edytor nie zapisze na niej twoich zmian.',
      'Twoje zmiany są w otwartym edytorze: pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.',
    ]);
  });

  it('names the size of a map past what the game loads and offers no file the import would refuse', () => {
    const large = failed({ kind: 'tooLarge', bytes: 140.8 * MIB });
    expect(large.lines[0]).toBe(
      'Mapa jest za duża, żeby gra ją wczytała: zajęłaby 140,8 MiB, a gra wczytuje najwyżej 128 MiB. Zmniejsz mapę albo usuń mapę podrzędną i zapisz ją ponownie.',
    );
    expect(large.actions).toEqual(['retry']);
  });

  it('says a map moved into the bin is there and offers to take it out with the edits', () => {
    const binned = failed({ kind: 'binned' });
    expect(binned.actions).toEqual(['restoreAndSave', 'saveAsNew']);
    expect(binned.lines[0]).toContain('przeniesiono w międzyczasie do kosza');
    expect(binned.lines[1]).toBe('Ostatni zapis z 14:32 jest nienaruszony.');
  });

  it('says a removed map is gone and offers only a save as a new map', () => {
    const removed = failed({ kind: 'removed' });
    expect(removed.actions).toEqual(['saveAsNew']);
    expect(removed.lines).toEqual([
      'Zapisaną mapę usunięto w międzyczasie z „Moich map”, na przykład w innym oknie.',
      'Twoje zmiany są w otwartym edytorze: pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.',
    ]);
  });
});
