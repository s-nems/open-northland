import { MAX_SUB_MAPS, SubMapId } from '@open-northland/data';
import * as mapFormat from '@open-northland/map-format';
import { MAX_TITLE_CHARS, type MetaDocument, validateMap } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapBytes, saveMap } from '../../src/io/index.js';
import { addSubMap, nextSubMap } from '../../src/sub-maps/index.js';
import { CONTENT_NAMES, SUB_MAP } from '../fixtures/map.js';
import { filesOf, LOWERING } from '../io/support.js';
import { SAVE_STAMP } from '../support/save-stamps.js';
import { GROUND, mapWithRules, RULES } from '../support/sub-map-rules.js';

const SIZE = { width: 60, height: 62 };

/** A cap on the map's documents in place of the game's: the fixture with a sub-map of `SIZE` fits under
 *  it, one with a sub-map of 200 x 200 cells does not. */
const CAP = 256 * 1024;

describe('adding a sub-map', () => {
  afterEach(() => vi.restoreAllMocks());

  it('adds a blank sub-map after the others under the next id, titled in the map language, as one step', async () => {
    const { model, history } = mapWithRules(new Map());
    const added = addSubMap(model, history, { size: SIZE, ground: GROUND, title: '  Wieża  ' }, RULES);

    expect(added).toEqual({ subMap: 's2' });
    expect(model.meta.subMaps.map(({ id, title }) => [id, title])).toEqual([
      [SUB_MAP, { pol: 'Jaskinia' }],
      ['s2', { pol: 'Wieża' }],
    ]);
    const scope = model.subMaps.get('s2');
    expect([scope?.terrain.width, scope?.terrain.height, scope?.terrain.names.materials]).toEqual([
      60,
      62,
      [GROUND],
    ]);
    expect([scope?.script.seats, scope?.script.units, scope?.briefing.pages]).toEqual([[], [], []]);
    expect(history.nextUndo?.name).toEqual({ key: 'rules.steps.addSubMap', params: { title: 'Wieża' } });
    // The map with it reads as the game reads a map, the sub-map under its own header.
    const save = await saveMap(model, [], null, {
      stamp: SAVE_STAMP,
      assetFile: () => undefined,
      content: LOWERING,
    });
    const names = {
      ...CONTENT_NAMES,
      materials: [...CONTENT_NAMES.materials, GROUND],
      patterns: [...CONTENT_NAMES.patterns, ...(scope?.terrain.names.patterns ?? [])],
    };
    expect(validateMap(filesOf(save?.documents ?? new Map()), names).ok).toBe(true);

    history.undo();
    expect([...model.subMaps.keys()]).toEqual([SUB_MAP]);
    expect(model.meta.subMaps).toHaveLength(1);
  });

  it('cuts a long title to what the format holds and throws for an empty one', () => {
    const { model, history } = mapWithRules(new Map());
    addSubMap(model, history, { size: SIZE, ground: GROUND, title: 'W'.repeat(MAX_TITLE_CHARS + 9) }, RULES);
    expect(model.meta.subMaps[1]?.title.pol).toHaveLength(MAX_TITLE_CHARS);
    expect(() => addSubMap(model, history, { size: SIZE, ground: GROUND, title: '   ' }, RULES)).toThrow(
      'title',
    );
    expect(model.meta.subMaps).toHaveLength(2);
  });

  it('refuses a sub-map that takes the map past the size the game loads, changing nothing', () => {
    vi.spyOn(mapFormat, 'MAX_MAP_DOCUMENT_BYTES', 'get').mockReturnValue(CAP);
    const { model, history } = mapWithRules(new Map());
    const large = { size: { width: 200, height: 200 }, ground: GROUND, title: 'Wieża' };
    expect(addSubMap(model, history, large, RULES)).toEqual({ refused: 'tooLarge' });
    expect([model.meta.subMaps.length, history.nextUndo]).toEqual([1, null]);
    expect(addSubMap(model, history, { ...large, size: SIZE }, RULES)).toEqual({ subMap: 's2' });
    expect(mapBytes(model).total).toBeLessThanOrEqual(CAP);
  });

  it('refuses a map listing as many sub-maps as the format holds, and one whose ids ran out', () => {
    const { model } = mapWithRules(new Map());
    const listing = (ids: readonly string[]): MetaDocument => ({
      ...model.meta,
      subMaps: ids.map((id) => ({ id: SubMapId.parse(id), title: { pol: id } })),
    });
    const full = Array.from({ length: MAX_SUB_MAPS }, (_, at) => `s${at + 1}`);
    expect(nextSubMap(listing(full))).toEqual({ refused: 'full' });
    expect(nextSubMap(listing(['s1', 's999999999']))).toEqual({ refused: 'noFreeId' });
    expect(nextSubMap(listing(['s7', 's3']))).toEqual({ subMap: 's8' });
  });
});
