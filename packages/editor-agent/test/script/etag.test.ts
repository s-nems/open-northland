import type { Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { ETAG_LENGTH, etagOf } from '../../src/script/etag.js';

const rule = (): Rule => ({
  id: 'r3',
  label: 'Atak',
  require: 'all',
  conditions: [{ kind: 'timePassed', seconds: 60 }],
  actions: [{ kind: 'sendGroup', group: 'gp1', destination: 'p1' }],
  repeat: true,
});

describe('the etag', () => {
  it('is equal for equal content, whatever the object or its key order', () => {
    const { id, label, ...rest } = rule();
    expect(etagOf(rule())).toBe(etagOf({ ...rest, label, id }));
    expect(etagOf(rule())).toMatch(new RegExp(`^[0-9a-f]{${ETAG_LENGTH}}$`));
  });

  it('changes with any edit of the content', () => {
    const before = etagOf(rule());
    const { repeat: _, ...once } = rule();
    const edits: readonly Rule[] = [
      { ...rule(), label: 'Obrona' },
      once,
      { ...rule(), conditions: [{ kind: 'timePassed', seconds: 61 }] },
      { ...rule(), actions: [{ kind: 'sendGroup', group: 'gp1', destination: 'p2' }] },
      { ...rule(), conditions: [], actions: [] },
    ];
    for (const edited of edits) expect(etagOf(edited)).not.toBe(before);
  });
});
