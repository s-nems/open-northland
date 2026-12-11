// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createToolCard } from '../../../../src/editor/controls/tool-card/card.js';

const part = (): HTMLElement => document.createElement('div');

describe('the settings card of an armed tool', () => {
  it('lays its groups in the order given, each shown while one of its parts is', () => {
    const [owner, level, size, replace] = [part(), part(), part(), part()];
    const card = createToolCard([
      { id: 'owner', caption: null, parts: [owner] },
      { id: 'properties', caption: 'Właściwości', parts: [level] },
      { id: 'placing', caption: 'Jak stawiasz', parts: [size] },
      { id: 'where', caption: 'Gdzie staje', parts: [replace] },
    ]);
    const shown = () =>
      [...card.element.querySelectorAll<HTMLElement>('[data-group]')]
        .filter((group) => !group.hidden)
        .map((group) => [group.dataset.group, group.querySelector('h4:not([hidden])')?.textContent ?? null]);
    owner.hidden = true;
    size.hidden = true;
    card.lay();
    expect(shown()).toEqual([
      ['properties', 'Właściwości'],
      ['where', 'Gdzie staje'],
    ]);
    owner.hidden = false;
    card.caption('properties', null);
    card.lay();
    expect(shown()).toEqual([
      ['owner', null],
      ['properties', null],
      ['where', 'Gdzie staje'],
    ]);
  });

  it('names what is armed in its head', () => {
    const card = createToolCard([{ id: 'own', caption: null, parts: [part()] }]);
    card.name({ title: 'Las mieszany', kind: 'Zestaw · Rośliny' });
    const texts = () =>
      [...card.element.querySelectorAll('header :is(h3, p)')].map((node) => node.textContent);
    expect(texts()).toEqual(['Las mieszany', 'Zestaw · Rośliny']);
    card.name({ title: 'Gumka', kind: null });
    expect(card.element.querySelector<HTMLElement>('header p')?.hidden).toBe(true);
  });
});
