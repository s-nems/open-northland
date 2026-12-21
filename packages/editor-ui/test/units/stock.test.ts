// @vitest-environment jsdom

import { systems } from '@open-northland/sim';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import { buildingShelves, stockList } from '../../src/units/stock.js';
import { openList } from '../support/dropdown.js';

/** A smithy of the fixture: it stores iron up to its slot and tools up to theirs, never bricks. */
const IRON_SLOT = 10;
const TOOL_SLOT = 20;
const SMITHY = new Map([
  ['iron', IRON_SLOT],
  ['tool_iron', TOOL_SLOT],
]);
const GOODS = [
  { slug: 'brick', name: 'Cegła' },
  { slug: 'iron', name: 'Żelazo' },
  { slug: 'tool_iron', name: 'Żelazne narzędzia' },
];
const NAMES = new Map(GOODS.map((good) => [good.slug, good.name]));

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
afterEach(() => document.body.replaceChildren());

interface Asked {
  readonly good: string;
  readonly count: number;
  readonly said: string;
}

function openStock(stock: readonly { good: string; amount: number }[]) {
  const asked: Asked[] = [];
  document.body.append(
    ...stockList({
      words,
      title: 'Zapasy w budynku',
      key: 'unit.stock',
      stock,
      enabled: true,
      goods: GOODS,
      slots: SMITHY,
      goodName: (slug) => NAMES.get(slug) ?? slug,
      goodIcons: () => {},
      told: () => '',
      set(good, count, _at, said) {
        asked.push({ good, count, said });
        return null;
      },
    }),
  );
  return asked;
}

const control = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`);
const click = (node: Element | null) => node?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
/** The goods „Dodaj towar…” lists, opened first. */
const offered = () => {
  openList(control('unit.stock.add'));
  return [...document.querySelectorAll('[data-key="unit.stock.add"] ~ [role="listbox"] [role="option"]')]
    .map((option) => option.textContent ?? '')
    .filter((text) => text !== words.players.start.addGood);
};
const rowOf = (good: string) => control(`unit.stock.${good}.count`)?.closest('li');

describe('a building stock list', () => {
  it('offers only the goods the building stores, adding no more than a slot holds', () => {
    const asked = openStock([{ good: 'iron', amount: 5 }]);
    expect(offered()).toEqual(['Żelazne narzędzia']);
    const option = [
      ...document.querySelectorAll('[data-key="unit.stock.add"] ~ [role="listbox"] [role="option"]'),
    ].find((node) => node.textContent === 'Żelazne narzędzia');
    click(option ?? null);
    expect(asked).toEqual([{ good: 'tool_iron', count: 5, said: '' }]);
  });

  it('stops the stepper at the slot and says why', () => {
    const asked = openStock([{ good: 'iron', amount: IRON_SLOT - 2 }]);
    click(control('unit.stock.iron.more'));
    expect(asked).toEqual([{ good: 'iron', count: IRON_SLOT, said: `Najwyżej ${IRON_SLOT}.` }]);
    document.body.replaceChildren();
    openStock([{ good: 'iron', amount: IRON_SLOT }]);
    expect((control('unit.stock.iron.more') as HTMLButtonElement).disabled).toBe(true);
    expect(rowOf('iron')?.classList.contains('editor-players__item--misfit')).toBe(false);
  });

  it('takes any good out in one press', () => {
    const asked = openStock([{ good: 'iron', amount: IRON_SLOT - 2 }]);
    expect(rowOf('iron')?.classList.contains('editor-players__item--misfit')).toBe(false);
    click(control('unit.stock.iron.remove'));
    expect(asked).toEqual([{ good: 'iron', count: 0, said: '' }]);
  });

  it('keeps a good the building cannot hold, marked, counted down only and removable', () => {
    const asked = openStock([
      { good: 'brick', amount: 30 },
      { good: 'tool_iron', amount: TOOL_SLOT + 5 },
    ]);
    const brick = rowOf('brick');
    expect(brick?.classList.contains('editor-players__item--misfit')).toBe(true);
    expect(brick?.textContent).toContain('Ten budynek tego nie przechowuje.');
    expect((control('unit.stock.brick.more') as HTMLButtonElement).disabled).toBe(true);
    expect(rowOf('tool_iron')?.textContent).toContain(`Mieści ${TOOL_SLOT}.`);
    expect((control('unit.stock.tool_iron.more') as HTMLButtonElement).disabled).toBe(true);
    click(control('unit.stock.tool_iron.less'));
    click(control('unit.stock.brick.remove'));
    expect(asked).toEqual([
      { good: 'tool_iron', count: TOOL_SLOT, said: '' },
      { good: 'brick', count: 0, said: '' },
    ]);
  });
});

describe("a building's shelves", () => {
  it('hold what the game takes of each good it stores where its map leaves it without a stock limit', () => {
    const choices = { stockSlots: () => SMITHY };
    const smithy = {
      id: 'u1',
      kind: 'building',
      hx: 4,
      hy: 4,
      seat: 0,
      houseType: 'smithy',
      set: 'viking',
    } as const;
    expect(buildingShelves(choices, smithy)).toBe(SMITHY);
    expect([...(buildingShelves(choices, { ...smithy, noStockLimit: true }) ?? [])]).toEqual([
      ['iron', systems.UNLIMITED_STOCK_CAPACITY],
      ['tool_iron', systems.UNLIMITED_STOCK_CAPACITY],
    ]);
  });
});
