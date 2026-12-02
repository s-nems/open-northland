import { describe, expect, it } from 'vitest';
import { addSubMap, renameSubMap, subMapTitleRefusal } from '../../src/sub-maps/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { GROUND, mapWithRules, RULES } from '../support/sub-map-rules.js';

describe("a sub-map's title", () => {
  it('refuses an empty title and one another sub-map carries, and lets a sub-map keep its own', () => {
    const { model, history } = mapWithRules(new Map());
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
    const { meta } = model;
    expect(subMapTitleRefusal(meta, '   ', null)).toEqual({ refused: 'empty' });
    expect(subMapTitleRefusal(meta, ' Jaskinia ', null)).toEqual({ refused: 'taken', place: 1 });
    expect(subMapTitleRefusal(meta, 'Jaskinia', 's2')).toEqual({ refused: 'taken', place: 1 });
    expect(subMapTitleRefusal(meta, 'Jaskinia', SUB_MAP)).toBeNull();
    expect(subMapTitleRefusal(meta, 'jaskinia', null)).toBeNull();
  });

  it('renames a sub-map as one step in the map language, and changes nothing for a refused title', () => {
    const { model, history } = mapWithRules(new Map());
    expect(renameSubMap(model, history, SUB_MAP, '  Grota  ')).toBeNull();
    expect(model.meta.subMaps[0]?.title).toEqual({ pol: 'Grota' });
    expect(history.nextUndo?.name.key).toBe('texts.steps.subMapTitle');
    history.undo();
    expect(model.meta.subMaps[0]?.title).toEqual({ pol: 'Jaskinia' });
    const before = model.meta;
    expect(renameSubMap(model, history, SUB_MAP, '')).toEqual({ refused: 'empty' });
    expect(model.meta).toBe(before);
    expect(() => renameSubMap(model, history, 's9', 'Studnia')).toThrow('s9');
  });

  it('refuses to either of two sub-maps of one name that name, and lets either take another', () => {
    const { model, history } = mapWithRules(new Map());
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
    const subMaps = model.meta.subMaps.map((subMap) => ({ ...subMap, title: { pol: 'Jaskinia' } }));
    model.setMeta({ ...model.meta, subMaps }, ['texts']);
    expect(subMapTitleRefusal(model.meta, 'Jaskinia', SUB_MAP)).toEqual({ refused: 'taken', place: 2 });
    expect(renameSubMap(model, history, 's2', 'Grota')).toBeNull();
    expect(model.meta.subMaps.map(({ title }) => title.pol)).toEqual(['Jaskinia', 'Grota']);
  });
});
