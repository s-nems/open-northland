// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  createKeyedList,
  type KeyedNode,
} from '../../../../../src/hud/statistics/tabs/economy/keyed-list.js';

const link = (key: string, shows: string): KeyedNode => ({
  key,
  shows,
  build: () => {
    const node = document.createElement('button');
    node.textContent = shows;
    return node;
  },
});

afterEach(() => document.body.replaceChildren());

describe('keyed list', () => {
  it('leaves an unchanged button in place and hands the focus to one built again or moved', () => {
    const body = document.createElement('div');
    document.body.append(body);
    const list = createKeyedList(body);
    list.write([link('flour', '3'), link('bread', '1')]);
    const [flour, bread] = body.children;
    if (!(flour instanceof HTMLElement)) throw new Error('the list wrote its buttons');
    flour.focus();

    list.write([link('flour', '3'), link('bread', '2')]);
    expect(body.children[0]).toBe(flour);
    expect(body.children[1]).not.toBe(bread);
    expect(document.activeElement).toBe(flour);

    list.write([link('grain', '0'), link('flour', '2')]);
    expect(body.children[1]?.textContent).toBe('2');
    expect(document.activeElement).toBe(body.children[1]);
  });
});
