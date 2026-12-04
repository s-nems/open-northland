import { describe, expect, it } from 'vitest';
import {
  type LabelledThing,
  layoutLabels,
  type ThingLabel,
} from '../../../src/editor/layers/label-layout.js';

const COUNTED = '{count} × {name}';
/** Every word 10 px wide a letter and 15 px high, so a label's box follows its text. */
const LETTER_PX = 10;
const sizeOf = (text: string) => ({ width: text.length * LETTER_PX, height: 15 });

const label = (
  kind: ThingLabel['kind'],
  name: string,
  count = 1,
  owner: number | null = null,
): ThingLabel => ({
  kind,
  name,
  count,
  owner,
});
const at = (thing: ThingLabel, x: number, y: number): LabelledThing => ({ label: thing, x, y });

describe('the layout of „Podpisy”', () => {
  it('gives alike things standing close on the screen one label with their count, and parts them zoomed in', () => {
    const cow = label('animal', 'Krowa');
    const herd = [at(cow, 0, 0), at(cow, 30, 0), at(cow, 0, 30), at(label('animal', 'Krowa', 1, 2), 10, 10)];
    // At 100 % the three wild cows stand within 40 px of the first; the owned one is another label.
    expect(layoutLabels(herd, 1, sizeOf, COUNTED).map(({ text }) => text)).toEqual(['3 × Krowa']);
    // Zoomed in 4 times they stand 120 px apart and each keeps its own label.
    const close = layoutLabels(herd, 4, sizeOf, COUNTED).map(({ text, x, y }) => [text, x, y]);
    expect(close).toEqual([
      ['Krowa', 0, 0],
      ['Krowa', 30, 0],
      ['Krowa', 10, 10],
      ['Krowa', 0, 30],
    ]);
  });

  it('counts the units of piles of one good together', () => {
    const piles = [at(label('goods', 'Amulet', 3), 0, 0), at(label('goods', 'Amulet', 2), 20, 0)];
    expect(layoutLabels(piles, 1, sizeOf, COUNTED).map(({ text }) => text)).toEqual(['5 × Amulet']);
  });

  it('leaves out a label that would cover one of a stronger kind, whatever their order', () => {
    const person = at(label('person', 'Drwal'), 0, 0);
    const tower = label('building', 'Wieża, poziom 2');
    expect(layoutLabels([person, at(tower, 50, 0)], 1, sizeOf, COUNTED).map(({ text }) => text)).toEqual([
      'Wieża, poziom 2',
    ]);
    // Far enough apart, both stay.
    expect(layoutLabels([person, at(tower, 400, 0)], 1, sizeOf, COUNTED)).toHaveLength(2);
  });
});
