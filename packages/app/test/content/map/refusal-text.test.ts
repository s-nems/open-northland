import type { MapsIndexPlayerSlot } from '@open-northland/data';
import { beforeEach, describe, expect, it } from 'vitest';
import { refusalNaming, refusalText, type ShownRefusal } from '../../../src/content/map/refusal-text.js';
import { setActiveLocale } from '../../../src/i18n/index.js';

const missing = (kind: string, name: string): ShownRefusal => ({
  reason: 'contentNames.missing',
  params: { kind, name },
});

const seat = (player: number, colorId: number, name?: string): MapsIndexPlayerSlot => ({
  player,
  type: 'human',
  tribeId: 1,
  colorId,
  ...(name === undefined ? {} : { name: { pol: name } }),
  claimable: true,
  hidden: false,
  aiAllowed: true,
  noneAllowed: false,
  hasComputerControl: false,
});

beforeEach(() => setActiveLocale('pol'));

describe('refusalText', () => {
  it('names the one building the pack lacks', () => {
    expect(refusalText({ refusals: [missing('houseType', 'kuznia')], omitted: 0 })).toBe(
      'Mapa używa budynku, którego nie ma w tej wersji gry: „kuznia”.',
    );
  });

  it('names a few of the first kind and counts the rest of every kind', () => {
    const refusals = [missing('good', 'miod'), missing('profession', 'pszczelarz'), missing('good', 'wosk')];
    expect(refusalText({ refusals: [...refusals, missing('good', 'piwo')], omitted: 6 })).toBe(
      'Mapa używa towarów, których nie ma w tej wersji gry: „miod”, „wosk” i jeszcze 8.',
    );
  });

  it('says which release made a map of a newer format, or only that it is newer', () => {
    expect(
      refusalText({
        refusals: [{ reason: 'version.newer', params: { format: 2, release: '0.9.0' } }],
        omitted: 0,
      }),
    ).toBe('Zrobiona w wersji 0.9.0. Zaktualizuj grę, żeby na niej zagrać.');
    expect(
      refusalText({
        refusals: [{ reason: 'version.newer', params: { format: 2, release: '' } }],
        omitted: 0,
      }),
    ).toBe('Zrobiona w nowszej wersji gry. Zaktualizuj grę, żeby na niej zagrać.');
  });

  it('names a player without a unit as the lobby does: from one, by its name, else its colour', () => {
    const refusal = (number: number): ShownRefusal => ({
      reason: 'playable.personSeatWithoutUnit',
      params: { seat: number },
    });
    const players = refusalNaming([seat(3, 0, 'Kupcy z południa'), seat(4, 1)], false);
    expect(refusalText({ refusals: [refusal(3)], omitted: 0 }, players)).toBe(
      'Gracz 4 (Kupcy z południa) nie ma żadnej jednostki.',
    );
    expect(refusalText({ refusals: [refusal(4)], omitted: 0 }, players)).toMatch(
      /^Gracz 5 \(\p{Ll}+\) nie ma/u,
    );
    expect(refusalText({ refusals: [refusal(5)], omitted: 0 }, players)).toBe(
      'Gracz 6 nie ma żadnej jednostki.',
    );
  });

  it("names a player of a map of the editor by its name first and the editor's number beside", () => {
    const refusal = (reason: ShownRefusal['reason'], number: number): ShownRefusal => ({
      reason,
      params: { seat: number },
    });
    const players = refusalNaming([seat(0, 0, 'Wikingowie1')], true);
    const said = (reason: ShownRefusal['reason'], number: number) =>
      refusalText({ refusals: [refusal(reason, number)], omitted: 0 }, players);
    expect(said('playable.personSeatWithoutUnit', 0)).toBe(
      'Gracz „Wikingowie1” (w edytorze: gracz 0) nie ma żadnej jednostki.',
    );
    expect(said('playable.personSeatWithoutUnit', 5)).toBe('W edytorze gracz 5 nie ma żadnej jednostki.');
    expect(said('fit.unlistedModuleSeat', 5)).toBe(
      'Dodatek mapy wskazuje gracza, którego na mapie nie ma (w edytorze: gracz 5).',
    );
  });

  it('names the kinds of a group a field does not take, and any other wrong kind as a missing thing', () => {
    const wrong = (expected: string, found: string): string =>
      refusalText({
        refusals: [{ reason: 'references.wrongKind', params: { id: 'gb3', expected, found } }],
        omitted: 0,
      });
    expect(wrong('people|vehicles', 'animals')).toBe(
      'Reguła mapy wskazuje grupę zwierząt tam, gdzie przyjmuje grupę ludzi lub wehikułów.',
    );
    expect(wrong('picture', 'recording')).toBe('Mapa wskazuje coś, czego już w niej nie ma.');
  });

  it('tells damaged files in one plain sentence whatever the stage found', () => {
    for (const reason of ['parse.invalidJson', 'shape.lane', 'identity.repeatedId'] as const)
      expect(
        refusalText({ refusals: [{ reason, params: { detail: 'Unexpected token' } }], omitted: 0 }),
      ).toBe('Pliki mapy są uszkodzone.');
  });

  it('says who a people lacks by his hero, weapon or profession, and which player has no people', () => {
    const text = (reason: ShownRefusal['reason'], params: ShownRefusal['params']) =>
      refusalText({ refusals: [{ reason, params }], omitted: 0 });
    expect(
      text('contentNames.unofferedFigure', { tribe: 'frank', profession: 'soldier', weapon: 'saber' }),
    ).toBe('Mapa używa postaci „saber” z plemienia „frank”, a w tej wersji gry to plemię takiej nie ma.');
    expect(text('contentNames.unofferedFigure', { profession: 'hero', hero: 'xena' })).toBe(
      'Mapa używa postaci „xena”, której w tej wersji gry nie ma żadne plemię.',
    );
    expect(text('contentNames.notAPeople', { tribe: 'werewolf' })).toBe(
      'Mapa tworzy osobę z plemienia „werewolf”, a to plemię potworów albo zwierząt.',
    );
    expect(text('contentNames.noOwnPeople', { seat: 2, tribe: 'werewolf' })).toBe(
      'Gracz 3 gra plemieniem „werewolf”, czyli potworami albo zwierzętami, a jego osoba nie ma podanego plemienia.',
    );
    expect(text('references.noSeatTribe', { seat: 4 })).toBe(
      'Coś na mapie należy do gracza 5, którego na mapie nie ma, i nie ma podanego plemienia.',
    );
    expect(text('references.noSeatTribe', { seat: 'every' })).toBe(
      'Reguła mapy tworzy osobę bez podanego plemienia.',
    );
  });

  it('gives a sentence without a parameter of the wrong type', () => {
    expect(refusalText({ refusals: [missing('nonsense', 'x')], omitted: 0 })).toBe(
      'Pliki mapy są uszkodzone.',
    );
    expect(
      refusalText({
        refusals: [{ reason: 'playable.personSeatWithoutUnit', params: { seat: 'three' } }],
        omitted: 0,
      }),
    ).toBe('Pliki mapy są uszkodzone.');
    expect(refusalText({ refusals: [], omitted: 0 })).toBe('Pliki mapy są uszkodzone.');
  });

  it('reads the same reason in the reader language only', () => {
    const stage = { refusals: [missing('tribe', 'troll')], omitted: 0 };
    setActiveLocale('eng');
    expect(refusalText(stage)).toBe('The map uses a tribe this version of the game does not have: “troll”.');
  });
});
