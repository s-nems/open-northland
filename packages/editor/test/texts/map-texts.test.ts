import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import { isMissing, type MapTextEntry, mapTexts } from '../../src/texts/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { textsFixture } from '../fixtures/texts.js';

/** An entry's place as one word: the meta field, or the scope and id of a record. */
const placeOf = ({ place }: MapTextEntry): string =>
  place.kind === 'record'
    ? `${place.subMap ?? ''}/${place.text}`
    : place.kind === 'subMapTitle'
      ? `subMapTitle ${place.subMap}`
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
      'modeName',
      'modeDetail',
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
      'modeDetail',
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
});
