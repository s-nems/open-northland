import { describe, expect, it } from 'vitest';
import { fill, parseTemplate } from '../../../src/rules/sentences/template.js';

describe('templates', () => {
  it('splits text, slots and optional parts', () => {
    expect(parseTemplate('gets {job}[, group: {people}]')).toEqual([
      { kind: 'text', text: 'gets ' },
      { kind: 'slot', name: 'job' },
      {
        kind: 'optional',
        name: 'people',
        tokens: [
          { kind: 'text', text: ', group: ' },
          { kind: 'slot', name: 'people' },
        ],
      },
    ]);
  });

  it('refuses nested, unbalanced and empty parts and stray braces', () => {
    expect(() => parseTemplate('[a [{b}]]')).toThrow('a part inside a part');
    expect(() => parseTemplate('a]')).toThrow('closed before it opens');
    expect(() => parseTemplate('[{a}')).toThrow('left open');
    expect(() => parseTemplate('[no slot]')).toThrow('without one slot');
    expect(() => parseTemplate('[{a} {b}]')).toThrow('without one slot');
    expect(() => parseTemplate('{1a}')).toThrow('stray brace');
  });

  it('fills a template and refuses one it cannot fill', () => {
    expect(fill('{number} ({name})', { number: 2, name: 'red' })).toBe('2 (red)');
    expect(() => fill('{number} ({name})', { number: 2 })).toThrow('name');
  });
});
