// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { setChildren } from '../../../../src/hud/dom/parts/dom.js';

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
