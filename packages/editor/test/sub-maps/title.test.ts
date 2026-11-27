import { describe, expect, it } from 'vitest';
import { addSubMap, renameSubMap, subMapTitleRefusal } from '../../src/sub-maps/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { GROUND, mapWithRules, RULES } from './support.js';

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
});
