// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuleRowView } from '../../../../../src/editor/reading/reading.js';
import { createRuleList } from '../../../../../src/editor/stages/rules/list/list.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** Hands the test the list's resize callback; jsdom lays nothing out. */
class ManualResizes {
  static made: ManualResizes[] = [];
  constructor(readonly callback: ResizeObserverCallback) {
    ManualResizes.made.push(this);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const NARROW_PX = 400;
const WIDE_PX = 700;

const ROW: RuleRowView = {
  number: 1,
  label: undefined,
  short: { lead: [], moreConditions: 0, action: null, moreActions: 0 },
  sentence: '',
  divider: null,
  kinds: { trigger: 'flow', results: [] },
  hit: null,
  repeat: null,
  goal: false,
  goalEmpty: false,
  offAtStart: false,
  skipped: false,
  warnings: 0,
  selected: false,
  picked: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  ManualResizes.made = [];
  document.body.replaceChildren();
});

/** A list of one folder with the one rule `view`, in the document. */
async function listOf(view: RuleRowView) {
  vi.stubGlobal('ResizeObserver', ManualResizes);
  const words = (await loadEditorMessages('eng')).rules;
  const list = createRuleList(
    words.list,
    {
      rule: () => view,
      folder: () => ({ name: 'Folder 1', typed: 'Folder 1', count: '1', warned: 0, only: true }),
      seatChip: () => undefined,
      kindName: (kind) => words.vocabulary.categories[kind],
    },
    {
      rule: () => {},
      folder: () => {},
      pickAll: () => {},
      duplicate: () => {},
      delete: () => {},
      renameFolder: () => {},
      removeFolder: () => {},
      moving: (id) => [id],
      moves: () => false,
      move: () => {},
      step: () => {},
      dropsBetween: () => true,
      lineDrop: () => null,
      takeLine: () => {},
    },
  );
  document.body.append(list.element);
  list.show(
    [
      { kind: 'folder', folder: 'f1', at: 0, shown: 1, total: 1, open: true },
      { kind: 'rule', rule: 'r1', folder: 'f1' },
    ],
    false,
  );
  return { list, words };
}

/** What the one row of the list shows: its name or short form, its hit, its kinds and their count. */
function rowParts() {
  const row = document.querySelector<HTMLElement>('.editor-rules__row');
  if (row === null) throw new Error('the list drew no row');
  const text = (selector: string) => row.querySelector(selector)?.textContent ?? null;
  return {
    row,
    name: text('.editor-rules__name'),
    short: text('.editor-rules__short'),
    found: text('.editor-rules__found'),
    kinds: [...row.querySelectorAll('.editor-rules__kind')].map((kind) => kind.getAttribute('aria-label')),
    more: text('.editor-rules__more'),
  };
}

describe("a rule's row", () => {
  it('shows a named rule by its name and the kinds of what it waits for and does, never a sentence', async () => {
    const { list, words } = await listOf({
      ...ROW,
      label: 'Wave 2',
      short: null,
      kinds: { trigger: 'places', results: ['people', 'messages'] },
    });
    const { categories } = words.vocabulary;
    const parts = rowParts();
    expect(parts).toMatchObject({ name: 'Wave 2', short: null, found: null, more: null });
    expect(parts.kinds).toEqual([categories.places, categories.people, categories.messages]);
    // Neither the row nor a part of it carries a description or a tip beyond its kinds and tags.
    expect(parts.row.hasAttribute('aria-description')).toBe(false);
    expect(parts.row.querySelector('.editor-rules__content')?.hasAttribute('title')).toBe(false);
    list.dispose();
  });

  it("shows a rule without a name by its short form in the name's place, the lines it cuts counted", async () => {
    const sentence = 'After 10 min, when player 2 is out: you win; then show a message. Once.';
    const { list } = await listOf({
      ...ROW,
      sentence,
      short: {
        lead: [{ kind: 'text', text: 'After 10 min' }],
        moreConditions: 1,
        action: [{ kind: 'text', text: 'you win' }],
        moreActions: 1,
      },
    });
    const parts = rowParts();
    expect(parts).toMatchObject({ name: null, short: 'After 10 min+1→you win+1' });
    expect(parts.row.querySelector('.editor-rules__title')?.getAttribute('aria-description')).toBe(sentence);
    list.dispose();
  });

  it('draws a divider between rules as a line with its title, no tags and no kinds', async () => {
    const { list, words } = await listOf({
      ...ROW,
      label: '---- Wave 2 ----',
      short: null,
      divider: 'Wave 2',
      offAtStart: true,
    });
    const parts = rowParts();
    expect(parts).toMatchObject({ name: null, short: null, kinds: [] });
    expect(parts.row.querySelector('.editor-rules__divider')?.textContent).toBe('Wave 2');
    expect(parts.row.querySelector('.editor-rules__tags')).toBeNull();
    expect(parts.row.getAttribute('aria-description')).toBe(words.list.dividerTip);
    list.dispose();
  });

  it('draws three kinds of result and counts the rest', async () => {
    const { list, words } = await listOf({
      ...ROW,
      label: 'Finale',
      short: null,
      kinds: { trigger: 'flow', results: ['messages', 'people', 'goods', 'map', 'ending'] },
    });
    const { categories } = words.vocabulary;
    const parts = rowParts();
    expect(parts.kinds).toEqual([categories.flow, categories.messages, categories.people, categories.goods]);
    expect(parts.more).toBe('+2');
    list.dispose();
  });

  it('shows beside the name the words around a phrase the search found inside the rule', async () => {
    const hit = { field: 'sentence', before: '…the ', match: 'carp', after: 'enter arrives' } as const;
    const { list } = await listOf({ ...ROW, label: 'Wave 2', short: null, hit });
    const parts = rowParts();
    expect(parts).toMatchObject({ name: 'Wave 2', found: '…the carpenter arrives' });
    expect(parts.row.querySelector('.editor-rules__found mark')?.textContent).toBe('carp');
    list.dispose();
  });
});

describe('the rule list', () => {
  it('stretches its stuck folder heading over the whole list whenever the panel changes its width', async () => {
    const { list } = await listOf(ROW);
    const scroller = list.element.querySelector<HTMLElement>('.editor-rules__scroll');
    const stuck = list.element.querySelector<HTMLElement>('.editor-rules__stuck');
    if (scroller === null || stuck === null) throw new Error('the list has no scroller or stuck heading');
    let width = NARROW_PX;
    Object.defineProperty(scroller, 'clientWidth', { get: () => width });
    const resized = (): void => {
      for (const observer of ManualResizes.made) observer.callback([], observer);
    };

    resized();
    expect(stuck.style.width).toBe(`${NARROW_PX}px`);
    width = WIDE_PX;
    resized();
    expect(stuck.style.width).toBe(`${WIDE_PX}px`);
    list.dispose();
  });
});
