import { describe, expect, it } from 'vitest';
import { type ProblemSubject, subjectKey } from '../../src/check/subject.js';

describe('subject key', () => {
  it('writes the stored intended-mark subject forms', () => {
    const subjects: [ProblemSubject, string][] = [
      [{ subMap: null, thing: { kind: 'map' } }, '/map'],
      [{ subMap: 's2', thing: { kind: 'seat', seat: 3 } }, 's2/seat3'],
      [{ subMap: null, thing: { kind: 'cell', cell: 41 } }, '/cell41'],
      [{ subMap: 's1', thing: { kind: 'id', id: 'r12' } }, 's1/r12'],
      [{ subMap: null, thing: { kind: 'id', id: 'sg4' } }, '/sg4'],
      [{ subMap: 's1', thing: { kind: 'asset', asset: '0123456789abcdef' } }, '/0123456789abcdef'],
    ];
    expect(subjects.map(([subject]) => subjectKey(subject))).toEqual(subjects.map(([, key]) => key));
  });
});
