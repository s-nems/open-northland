import { MAX_DESCRIPTION_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { describeSubMap } from '../../src/sub-maps/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { mapWithRules } from '../support/sub-map-rules.js';

describe("a sub-map's description", () => {
  it('is written in the map language as one step, cut to the format, and an empty one leaves', () => {
    const { model, history } = mapWithRules(new Map());
    describeSubMap(model, history, SUB_MAP, '  Ciemna grota.  ');
    expect(model.meta.subMaps[0]?.description).toEqual({ pol: 'Ciemna grota.' });
    expect(history.nextUndo?.name.key).toBe('texts.steps.subMapDescription');
    describeSubMap(model, history, SUB_MAP, 'x'.repeat(MAX_DESCRIPTION_CHARS + 1));
    expect(model.meta.subMaps[0]?.description?.pol).toHaveLength(MAX_DESCRIPTION_CHARS);
    describeSubMap(model, history, SUB_MAP, ' ');
    expect(model.meta.subMaps[0]).toEqual({ id: SUB_MAP, title: { pol: 'Jaskinia' } });
    history.undo();
    history.undo();
    expect(model.meta.subMaps[0]?.description).toEqual({ pol: 'Ciemna grota.' });
    expect(() => describeSubMap(model, history, 's9', 'Studnia')).toThrow('s9');
  });

  it('records no step for the description it already has', () => {
    const { model, history } = mapWithRules(new Map());
    describeSubMap(model, history, SUB_MAP, 'Ciemna grota.');
    const step = history.nextUndo;
    describeSubMap(model, history, SUB_MAP, 'Ciemna grota. ');
    expect(history.nextUndo).toBe(step);
  });
});
