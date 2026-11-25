// @vitest-environment jsdom

import type { Sentence } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import {
  optionalLabel,
  sentenceNodes,
} from '../../../../../src/entries/editor/stages/rules/sentence-view.js';

describe('sentence nodes', () => {
  it('puts the parts a sentence leaves out after its words, never between them', () => {
    const sentence: Sentence = [
      { kind: 'text', text: 'w punkcie ' },
      { kind: 'slot', field: 'point', text: '„Plaża”' },
      {
        kind: 'optional',
        field: 'tribe',
        shown: false,
        parts: [
          { kind: 'text', text: ', plemię: ' },
          { kind: 'slot', field: 'tribe', text: null },
        ],
      },
      {
        kind: 'optional',
        field: 'people',
        shown: true,
        parts: [
          { kind: 'text', text: ', grupa: ' },
          { kind: 'slot', field: 'people', text: '„Fala”' },
        ],
      },
    ];
    const nodes = sentenceNodes(sentence, {
      slot: (part, within) => document.createTextNode(`[${part.field}${within === null ? '' : '?'}]`),
      hidden: (part) => document.createTextNode(`+${optionalLabel(part)}`),
    });
    expect(nodes.map((node) => node.textContent).join('')).toBe(
      'w punkcie [point], grupa: [people?] +plemię',
    );
  });
});
