import type { ResizeLosses } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import {
  emptiedLines,
  lostLines,
  rowsMovedOver,
  sideLines,
  strayLines,
} from '../../../../../src/entries/editor/stages/terrain/resize-lines.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const NOTHING: ResizeLosses = {
  objects: new Map(),
  owned: 0,
  shoals: 0,
  roads: 0,
  tinted: 0,
  handFixed: 0,
  units: [],
  links: 0,
  offers: 0,
  places: [],
  weather: { clipped: 0, removed: 0 },
  siege: null,
  heroes: null,
  startPositions: 0,
  views: 0,
  mapViews: 0,
  marks: 0,
};

describe('the lines of a resize', () => {
  it('says what each side gains and loses, and when the top gives its odd row to the bottom', async () => {
    const words = (await loadEditorMessages('pol')).terrain.resize;
    const current = { width: 100, height: 80 };
    const frame = { width: 90, height: 85, west: -5, north: 4 };
    expect(sideLines(words, current, frame)).toEqual([
      'Dochodzi: 4 wiersze u góry, 1 wiersz u dołu.',
      'Ubywa: 5 kolumn z lewej, 5 kolumn z prawej.',
    ]);
    expect(rowsMovedOver(current, frame, 'c')).toBe(true);
    expect(rowsMovedOver(current, frame, 'n')).toBe(false);
  });

  it('counts what a crop cuts off by kind, the start and the units first, the landscape last', async () => {
    const words = await loadEditorMessages('pol');
    const script = rulesScript();
    const [point, area] = script.places;
    if (point === undefined || area === undefined) throw new Error('the fixture has places');
    const lost: ResizeLosses = {
      ...NOTHING,
      objects: new Map([
        ['tree 01', 3],
        ['oak', 2],
        ['stone 01', 4],
      ]),
      owned: 1,
      units: script.units.slice(0, 2),
      places: [
        { place: point, rules: ['r3'], planFields: 1 },
        { place: area, rules: [], planFields: 0 },
      ],
      siege: { off: true, targets: 0, landings: 0, porters: false },
      heroes: { removed: 2, off: false },
      views: 3,
      weather: { clipped: 1, removed: 0 },
    };
    const lines = lostLines(
      {
        words,
        script,
        categoryOf: (name) => (name === 'stone 01' ? 'rocks' : 'trees'),
        isHeadquarters: (house) => house === 'viking hq',
      },
      lost,
    );
    expect(lines).toEqual([
      'start gracza 1 (czerwony): jego kwatera główna stoi w uciętej części',
      'osoby: 1',
      'budynki: 1',
      'punkt Plaża: używa go 1 reguła (#3), jej pole zostanie puste',
      'punkt Plaża: wskazuje go 1 pole planu komputera, zostanie puste',
      'obszar Wioska: żadna reguła go nie używa',
      'oblężenie: wyłączy się, bo jego twierdza albo każdy cel leży w uciętej części, a na razie nie da się go włączyć z powrotem',
      'bohaterowie: 2',
      '3 przesunięcia widoku gry w odprawie pokazują uciętą część: znikną, a strony nie przesuną już tam widoku',
      'obszary pogody przycięte do nowej mapy: 1',
      'drzewa: 5',
      'skały: 4',
      'mury i bramy: 1',
    ]);
    expect(emptiedLines(words.terrain.resize, lost)).toEqual([
      'Gra nie wczyta mapy, dopóki pustych pól nie uzupełnisz.',
      'Lista reguł pokaże te reguły pod filtrem „Do uzupełnienia”.',
    ]);
    const planOnly = { ...lost, places: [{ place: point, rules: [], planFields: 2 }] };
    expect(emptiedLines(words.terrain.resize, planOnly)).toEqual([
      'Gra nie wczyta mapy, dopóki pustych pól nie uzupełnisz.',
    ]);
    expect(emptiedLines(words.terrain.resize, NOTHING)).toEqual([]);
  });

  it('names a place without a name by its node, and groups the digits of large counts', async () => {
    const words = await loadEditorMessages('pol');
    const script = rulesScript();
    const [point] = script.places;
    if (point === undefined) throw new Error('the fixture has places');
    const { label: _, ...unnamed } = point;
    const lines = lostLines(
      { words, script, categoryOf: () => 'trees', isHeadquarters: () => false },
      {
        ...NOTHING,
        objects: new Map([['tree 01', 17_591]]),
        places: [{ place: unnamed, rules: [], planFields: 0 }],
      },
    );
    expect(lines).toEqual([
      `punkt bez nazwy na ${point.hx}, ${point.hy}: żadna reguła go nie używa`,
      'drzewa: 17\u00a0591',
    ]);
  });

  it('says what stood off the map already and moves on with it', async () => {
    const words = (await loadEditorMessages('pol')).terrain.resize;
    expect(strayLines(words, { places: 2, views: 1, mapViews: 2 })).toEqual([
      '2 miejsca leżały poza mapą już przed zmianą: przesuwają się razem z nią.',
      '1 przesunięcie widoku gry w odprawie pokazywało miejsce poza mapą już przed zmianą: przesuwa się razem z nią.',
      '2 widoki mapy w odprawie pokazywały miejsca poza mapą już przed zmianą: przesuwają się razem z nią.',
    ]);
    expect(strayLines(words, { places: 0, views: 0, mapViews: 0 })).toEqual([]);
  });
});
