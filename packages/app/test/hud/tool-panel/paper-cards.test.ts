import type { Paper } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { paperCards, plansCount } from '../../../src/hud/tool-panel/paper-cards.js';

/** The papers page model: which papers become cards, how alike plans fold, and the change key. */

const WELL = 10;
const STORE = 9;

describe('paper cards', () => {
  it('lists the placing kinds only, in first-slot order, alike plans folded with a count', () => {
    const papers: Paper[] = [
      { kind: 'placeAny', param: 0 },
      { kind: 'indulgence', param: 0 },
      { kind: 'placeHouse', param: WELL },
      { kind: 'buildPermit', param: WELL },
      { kind: 'placeAny', param: 0 },
      { kind: 'placeStockedHouse', param: STORE },
      { kind: 'learnPermit', param: 3 },
      { kind: 'producePermit', param: 4 },
      { kind: 'placeAny', param: 0 },
      { kind: 'placeHouse', param: WELL },
    ];
    const cards = paperCards(papers);
    expect(cards.map((card) => [card.paper.kind, card.count, card.house])).toEqual([
      ['placeAny', 3, null],
      ['placeHouse', 2, WELL],
      ['placeStockedHouse', 1, STORE],
    ]);
    expect(plansCount(cards)).toBe(6); // the Papers button counts every plan, not every card
    expect(paperCards([{ kind: 'indulgence', param: 0 }])).toEqual([]);
  });
});
