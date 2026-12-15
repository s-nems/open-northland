// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { element, setChildren } from '../../../../src/hud/dom/parts/dom.js';

describe('setChildren', () => {
  it('puts the nodes in order and leaves a node in its place where it stays', () => {
    const parent = document.createElement('ol');
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    });
    if (a === undefined || b === undefined || c === undefined || d === undefined)
      throw new Error('four items');
    parent.append(a, b, c);
    const moved: Node[] = [];
    new MutationObserver((records) => {
      for (const record of records) moved.push(...record.removedNodes);
    }).observe(parent, { childList: true });
    setChildren(parent, [a, d, c]);
    expect([...parent.children].map((node) => node.textContent)).toEqual(['a', 'd', 'c']);
    return Promise.resolve().then(() => expect(moved).toEqual([b]));
  });
});

describe('element', () => {
  it('gives each element of a glyph its own copy of the parsed markup', () => {
    const glyph = '<svg class="on-glyph" viewBox="0 0 24 24"><path d="M5 7h14"></path></svg>';
    const first = element('span', 'a', glyph);
    const second = element('span', 'b', glyph);
    second.querySelector('path')?.setAttribute('d', 'M0 0');
    expect(first.innerHTML).toBe(glyph);
    expect(second.firstChild).not.toBe(first.firstChild);
    expect(element('span', 'c', glyph).innerHTML).toBe(glyph);
  });
});
