import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import { commitTextEdit, isMissing, type MapTextEntry, mapTexts, setText } from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { textsFixture } from '../fixtures/texts.js';

/** An entry's place as one word: the meta field, or the scope and id of a record. */
const placeOf = ({ place }: MapTextEntry): string =>
  place.kind === 'record'
    ? `${place.subMap ?? ''}/${place.text}`
    : 'subMap' in place
      ? `${place.kind} ${place.subMap}`
      : place.kind;

function opened() {
  const model = openMapModel(textsFixture().map);
  return { model, texts: mapTexts(model) };
}

describe('the map texts', () => {
  it('lists the meta texts, then each scope’s records by first use, then the records nothing names', () => {
    const { texts } = opened();
    expect(texts.entries().map(placeOf)).toEqual([
      'title',
      'description',
      `subMapTitle ${SUB_MAP}`,
      `subMapDescription ${SUB_MAP}`,
      'modeTitle',
      'modeDescription',
      ...['t2', 't3', 't4', 't6', 't7', 't5', 't1', 't8', 't9', 't10', 't11', 't12', 't13'].map(
        (id) => `/${id}`,
      ),
      `${SUB_MAP}/t1`,
    ]);
  });

  it('shows a record where a use shows it: not in a skipped rule, not as a short name, not unnamed', () => {
    const { texts } = opened();
    const hidden = texts
      .entries()
      .filter((entry) => !entry.shown)
      .map(placeOf);
    expect(hidden).toEqual(['/t3', '/t8', '/t12', '/t13']);
    const group = texts.entries().find((entry) => placeOf(entry) === '/t5');
    expect(group?.uses.map((use) => use.kind)).toEqual(['line', 'groupName']);
  });

  it('reads the languages every text is written in, in registry order', () => {
    expect(opened().texts.languages()).toEqual(['pol', 'eng']);
  });
});

describe('a missing translation', () => {
  it('counts every text the game shows in the required language and not in the other', () => {
    const { texts } = opened();
    expect([texts.missingCount('eng'), texts.missingCount('ger')]).toEqual([8, 15]);
    expect(
      texts
        .entries()
        .filter((entry) => isMissing(entry, 'eng', 'pol'))
        .map(placeOf),
    ).toEqual([
      'description',
      `subMapTitle ${SUB_MAP}`,
      'modeDescription',
      '/t4',
      '/t6',
      '/t7',
      '/t11',
      `${SUB_MAP}/t1`,
    ]);
  });

  it('leaves out a skipped rule’s text and a short name, and counts a player’s name', () => {
    const { texts } = opened();
    const entry = (place: string) => {
      const found = texts.entries().find((each) => placeOf(each) === place);
      if (found === undefined) throw new Error(`no entry ${place}`);
      return found;
    };
    expect(isMissing(entry('/t8'), 'eng', 'pol')).toBe(false);
    expect(isMissing(entry('/t3'), 'eng', 'pol')).toBe(false);
    expect(isMissing(entry('/t4'), 'eng', 'pol')).toBe(true);
    // Not written in the required language: nothing to translate from.
    expect(isMissing(entry('/t13'), 'eng', 'pol')).toBe(false);
  });

  it('counts the title and text of an editor page, and never its recording', () => {
    const { texts } = opened();
    const pages = texts
      .entries()
      .filter((entry) => isMissing(entry, 'ger', 'pol'))
      .filter((entry) => entry.uses[0]?.kind === 'page');
    expect(pages.map(placeOf)).toEqual(['/t10', '/t11', `${SUB_MAP}/t1`]);
  });

  it("counts a sub-map's description once it is written in the required language", () => {
    const { model, texts } = opened();
    const place = { kind: 'subMapDescription', subMap: SUB_MAP } as const;
    const before = texts.missingCount('eng');
    const entry = texts.entryOf(place);
    if (entry === undefined) throw new Error('a listed sub-map has a description entry');
    commitTextEdit(model, createHistory(), setText(model, entry, 'pol', 'Ciemna grota.'));
    expect(texts.missingCount('eng')).toBe(before + 1);
    expect(texts.entryOf(place)?.words).toEqual({ pol: 'Ciemna grota.' });
  });
});
