import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { saveDocuments } from '../../src/io/index.js';
import { openMapModel } from '../../src/model/index.js';
import { commitTextEdit, mapTexts, setText } from '../../src/texts/index.js';
import { clearMode, setModeOf } from '../../src/texts/mode.js';
import { openedFixture } from '../fixtures/map.js';
import { SAVE_STAMP } from '../support/save-stamps.js';

function opened() {
  const { map, stored } = openedFixture();
  return { model: openMapModel(map), stored, history: createHistory() };
}

describe('mode of this map', () => {
  it('becomes a mode of the picked map named as the map is titled, as one undo step of the texts', () => {
    const { model, stored, history } = opened();
    const on = setModeOf(model, 'fjord');
    expect(on.step.key).toBe('texts.steps.modeOn');
    commitTextEdit(model, history, on);
    expect(model.meta.listing.mode).toEqual({ of: 'fjord', title: { pol: 'Dolina' } });
    history.undo();
    expect(saveDocuments(model, model.edited(0), stored, SAVE_STAMP).writes).toEqual([]);
  });

  it('changes only the map of a mode already set, keeping its name and line', () => {
    const { model, history } = opened();
    commitTextEdit(model, history, setModeOf(model, 'fjord'));
    const line = mapTexts(model).entryOf({ kind: 'modeDescription' });
    if (line === undefined) throw new Error('a mode offers its line');
    commitTextEdit(model, history, setText(model, line, 'pol', 'Trudniej.'));
    const moved = setModeOf(model, 'forteca');
    expect(moved.step.key).toBe('texts.steps.modeOf');
    commitTextEdit(model, history, moved);
    expect(model.meta.listing.mode).toEqual({
      of: 'forteca',
      title: { pol: 'Dolina' },
      description: { pol: 'Trudniej.' },
    });
  });

  it('clears the mode with its name and line, and leaves a map that is none as it is', () => {
    const { model, history } = opened();
    const before = model.meta;
    commitTextEdit(model, history, clearMode(model));
    expect(model.meta).toBe(before);
    commitTextEdit(model, history, setModeOf(model, 'fjord'));
    commitTextEdit(model, history, clearMode(model));
    expect(model.meta.listing.mode).toBeUndefined();
  });

  it("gives an imported base map's own rules a map, keeping the mode's name", () => {
    const { model, history } = opened();
    const own = { ...model.meta, listing: { ...model.meta.listing, mode: { title: { pol: 'Bitwa' } } } };
    commitTextEdit(model, history, {
      step: { key: 'texts.steps.modeOn', params: {} },
      subMap: null,
      swaps: [{ document: 'meta', base: model.meta, next: own, parts: ['texts'] }],
      clipped: false,
    });
    commitTextEdit(model, history, setModeOf(model, 'forteca'));
    expect(model.meta.listing.mode).toEqual({ of: 'forteca', title: { pol: 'Bitwa' } });
  });

  it('refuses to be a mode of itself or of no map', () => {
    const { model } = opened();
    expect(() => setModeOf(model, model.meta.header.map)).toThrow(RangeError);
    expect(() => setModeOf(model, 'Not A Map')).toThrow(RangeError);
  });
});
