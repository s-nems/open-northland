// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToolCard } from '../../../src/controls/tool-card/card.js';

const part = (): HTMLElement => document.createElement('div');
const WORDS = { below: 'Below: {groups}', more: 'More settings below' };
/** The stage a card stands in, its keyboard taken back by `keyboardBack`. */
const stage = (keyboardBack = (): void => {}) => ({ signal: new AbortController().signal, keyboardBack });

/** What the card's observer calls back as its body or a group resizes. */
let resized = (): void => {};
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Give `node` the layout jsdom does not compute. */
function laidOut(node: HTMLElement, box: Readonly<Record<string, number>>): void {
  for (const [key, value] of Object.entries(box))
    Object.defineProperty(node, key, { configurable: true, writable: true, value });
}

describe('the settings card of an armed tool', () => {
  it('lays its groups in the order given, each shown while one of its parts is', () => {
    const [owner, level, size, replace] = [part(), part(), part(), part()];
    const card = createToolCard(
      [
        { id: 'owner', caption: null, parts: [owner] },
        { id: 'properties', caption: 'Properties', parts: [level] },
        { id: 'placing', caption: 'Placing', parts: [size] },
        { id: 'where', caption: 'Where', parts: [replace] },
      ],
      WORDS,
      stage(),
    );
    const shown = () =>
      [...card.element.querySelectorAll<HTMLElement>('[data-group]')]
        .filter((group) => !group.hidden)
        .map((group) => [group.dataset.group, group.querySelector('h4:not([hidden])')?.textContent ?? null]);
    owner.hidden = true;
    size.hidden = true;
    card.lay();
    expect(shown()).toEqual([
      ['properties', 'Properties'],
      ['where', 'Where'],
    ]);
    owner.hidden = false;
    card.caption('properties', null);
    card.lay();
    expect(shown()).toEqual([
      ['owner', null],
      ['properties', null],
      ['where', 'Where'],
    ]);
  });

  it('names what is armed in its head', () => {
    const card = createToolCard([{ id: 'own', caption: null, parts: [part()] }], WORDS, stage());
    card.name({ title: 'Mixed forest', kind: 'Set · Plants' });
    const texts = () =>
      [...card.element.querySelectorAll('header :is(h3, p)')].map((node) => node.textContent);
    expect(texts()).toEqual(['Mixed forest', 'Set · Plants']);
    card.name({ title: 'Gumka', kind: null });
    expect(card.element.querySelector<HTMLElement>('header p')?.hidden).toBe(true);
  });

  it('names the groups past its lower edge on a line that scrolls to the next of them', () => {
    const controls = [0, 1, 2].map(() => document.createElement('button'));
    const [properties, placing, where] = controls.map((control) => {
      const row = part();
      row.append(control);
      return row;
    });
    if (properties === undefined || placing === undefined || where === undefined)
      throw new Error('three rows');
    const card = createToolCard(
      [
        { id: 'properties', caption: 'Properties', parts: [properties] },
        { id: 'placing', caption: 'Placing', parts: [placing] },
        { id: 'where', caption: 'Where', parts: [where] },
      ],
      WORDS,
      stage(),
    );
    const body = card.element.querySelector<HTMLElement>('.editor-toolcard__body');
    const below = card.element.querySelector<HTMLButtonElement>('.editor-toolcard__below');
    const groups = [...card.element.querySelectorAll<HTMLElement>('[data-group]')];
    if (body === null || below === null) throw new Error('the card has a body and a line under it');
    document.body.append(card.element);
    laidOut(body, { scrollTop: 0, clientHeight: 70 });
    for (const [at, group] of groups.entries()) {
      laidOut(group, { offsetTop: at * 80, offsetHeight: 60 });
      const caption = group.querySelector('h4');
      if (caption !== null) laidOut(caption, { offsetHeight: 14 });
    }
    resized();
    expect(below.hidden).toBe(false);
    expect(below.textContent).toMatch(/^Below: Placing.+Where$/);
    below.click();
    // The named group comes in whole, its bottom at the view's.
    expect(body.scrollTop).toBe(70);
    expect(document.activeElement).toBe(controls[1]);
    body.dispatchEvent(new Event('scroll'));
    expect(below.textContent).toBe('Below: Where');
    // A line hiding while it holds the keyboard hands it on, never to the page.
    below.focus();
    body.scrollTop = 160;
    body.dispatchEvent(new Event('scroll'));
    expect(below.hidden).toBe(true);
    expect(document.activeElement).toBe(controls[2]);
    card.element.remove();
  });

  it('hands the keyboard to its stage when the line hides and no group shown has a control', () => {
    let backs = 0;
    const card = createToolCard(
      [
        { id: 'properties', caption: 'Properties', parts: [part()] },
        { id: 'notes', caption: null, parts: [part()] },
      ],
      WORDS,
      stage(() => backs++),
    );
    const body = card.element.querySelector<HTMLElement>('.editor-toolcard__body');
    const below = card.element.querySelector<HTMLButtonElement>('.editor-toolcard__below');
    if (body === null || below === null) throw new Error('the card has a body and a line under it');
    document.body.append(card.element);
    laidOut(body, { scrollTop: 0, clientHeight: 70 });
    for (const [at, group] of [...card.element.querySelectorAll<HTMLElement>('[data-group]')].entries())
      laidOut(group, { offsetTop: at * 80, offsetHeight: 60 });
    resized();
    expect(below.textContent).toBe('More settings below');
    below.focus();
    below.click();
    body.dispatchEvent(new Event('scroll'));
    expect(below.hidden).toBe(true);
    expect(backs).toBe(1);
    card.element.remove();
  });
});
