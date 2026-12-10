import { beforeAll, describe, expect, it } from 'vitest';
import type { CopyOf } from '../../../../src/editor/save/open.js';
import type { SaveFailure } from '../../../../src/editor/save/protocol.js';
import { saveCause, saveView } from '../../../../src/editor/shell/top/save-view.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const MIB = 1024 * 1024;
const TAG = 'pl-PL';
/** A save of the same day as `NOW`, and one of a day before. */
const NOW = new Date(2026, 10, 25, 18, 0);
const TODAY = new Date(2026, 10, 25, 14, 32).toISOString();
const EARLIER = new Date(2026, 10, 20, 9, 5).toISOString();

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
  it('says a copy is not in the library yet and what its first save does, before any save', () => {
    const copy = view({ status: 'saved', stored: false, failure: null, savedAt: null });
    expect(copy).toMatchObject({ mark: 'copy', label: 'Kopia, niezapisana', actions: ['saveCopy'] });
    expect(copy.lines).toEqual([
      'To kopia mapy z gry. Zapis doda ją do „Moich map” jako nową mapę, a mapa z gry zostanie bez zmian.',
    ]);
  });

  it('says a copy of a campaign mission is a map of its own, with the sub-maps it has', () => {
    const copy = { status: 'saved', stored: false, failure: null, savedAt: null } as const;
    expect(view(copy, 'mission').lines.slice(1)).toEqual(['Kopia to osobna mapa poza kampanią.']);
    expect(view(copy, 'missionWithSubMaps').lines.slice(1)).toEqual([
      'Kopia to osobna mapa poza kampanią, z mapami podrzędnymi tej mapy.',
    ]);
    expect(view({ ...copy, stored: true }, 'mission').lines).toEqual(view({ ...copy, stored: true }).lines);
  });

  it('offers the save while the map holds changes and nothing once it is saved, with the last save', () => {
    const unsaved = view({ status: 'unsaved', stored: true, failure: null, savedAt: TODAY });
    expect(unsaved).toMatchObject({ mark: 'unsaved', label: 'Niezapisane zmiany', actions: ['save'] });
    expect(unsaved.lines.at(-1)).toBe('Ostatni zapis: 14:32.');
    const saved = view({ status: 'saved', stored: true, failure: null, savedAt: EARLIER });
    expect(saved).toMatchObject({ mark: 'saved', label: 'Zapisano', actions: [] });
    expect(saved.lines.at(-1)).toBe('Ostatni zapis: 20.11.2026, 09:05.');
    expect(saved.tip).toBe('Zapisano. Ostatni zapis: 20.11.2026, 09:05');
    expect(view({ status: 'saving', stored: true, failure: null, savedAt: TODAY }).actions).toEqual([]);
  });

  it('names what a full store ran out of, with the size the map needs', () => {
    expect(saveCause({ kind: 'full', where: 'browser', needs: 1.26 * MIB }, words)).toBe(
      'Za mało miejsca w przeglądarce na tę mapę (1,3 MiB).',
    );
    expect(saveCause({ kind: 'full', where: 'disk', needs: 1000 }, words)).toBe(
      'Za mało miejsca na dysku na tę mapę (0,1 MiB).',
    );
  });

  it('says a refused save left the last one whole and the changes in the editor, and offers to try again', () => {
    const full = failed({ kind: 'full', where: 'disk', needs: 26 * MIB }, TODAY, 3);
    expect(full).toMatchObject({
      mark: 'failed',
      label: 'Nie zapisano',
      actions: ['retry', 'exportFile', 'openLibrary'],
    });
    expect(full.lines.slice(1)).toEqual([
      'Ostatni zapis z 14:32 jest nienaruszony.',
      'Niezapisane: 3 zmiany.',
      'Twoje zmiany są w otwartym edytorze: pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.',
    ]);
    expect(failed({ kind: 'full', where: 'disk', needs: MIB }, TODAY, 5).lines[2]).toBe(
      'Niezapisane: 5 zmian.',
    );
    const other = failed({ kind: 'failed', message: 'Disk I/O failed' }, null);
    expect(other.lines.slice(0, 2)).toEqual([
      'Nie udało się zapisać mapy.',
      'Tej mapy nie ma jeszcze w „Moich mapach”.',
    ]);
    expect([other.details, full.details]).toEqual(['Disk I/O failed', null]);
  });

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

  it('counts the changes of an edited copy, which nothing keeps until its first save', () => {
    const edited = view({ status: 'unsaved', stored: false, failure: null, savedAt: null, unsavedSteps: 3 });
    expect(edited).toMatchObject({
      mark: 'copyChanged',
      label: 'Kopia: 3 niezapisane zmiany',
      actions: ['saveCopy'],
    });
    expect(edited.tip).toBe(
      'Kopia: 3 niezapisane zmiany. Nic z tej kopii nie jest zachowane do pierwszego zapisu (Ctrl+S).',
    );
    expect(edited.lines.at(-1)).toBe('Nic z tej kopii nie jest zachowane do pierwszego zapisu (Ctrl+S).');
    expect(view({ status: 'unsaved', stored: false, failure: null, savedAt: null }).label).toBe(
      'Kopia, niezapisane zmiany',
    );
  });

  it('calls a new map new, not a copy, until its first save', () => {
    const untouched = view({ status: 'saved', stored: false, failure: null, savedAt: null }, 'new');
    expect(untouched).toMatchObject({ mark: 'copy', label: 'Nowa mapa, niezapisana', actions: ['saveNew'] });
    expect(untouched.lines).toEqual([
      'To nowa mapa. Pierwszy zapis doda ją do „Moich map”, a od tej chwili zapisuje się sama.',
    ]);
    const edited = view(
      { status: 'unsaved', stored: false, failure: null, savedAt: null, unsavedSteps: 2 },
      'new',
    );
    expect(edited.tip).toBe(
      'Nowa mapa: 2 niezapisane zmiany. Nic z tej mapy nie jest zachowane do pierwszego zapisu (Ctrl+S).',
    );
    const saved = view({ status: 'saved', stored: true, failure: null, savedAt: TODAY }, 'new');
    expect(saved).toEqual(view({ status: 'saved', stored: true, failure: null, savedAt: TODAY }));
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
