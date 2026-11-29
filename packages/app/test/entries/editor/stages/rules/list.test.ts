// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRuleList, type RuleRowView } from '../../../../../src/entries/editor/stages/rules/list.js';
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

describe('the rule list', () => {
  it('stretches its stuck folder heading over the whole list whenever the panel changes its width', async () => {
    vi.stubGlobal('ResizeObserver', ManualResizes);
    const words = (await loadEditorMessages('eng')).rules.list;
    const list = createRuleList(
      words,
      {
        rule: () => ROW,
        folder: () => ({ name: 'Folder 1', count: '1', warned: 0, only: true }),
        seatChip: () => undefined,
      },
      {
        rule: () => {},
        folder: () => {},
        pickAll: () => {},
        delete: () => {},
        renameFolder: () => {},
        removeFolder: () => {},
        moving: (id) => [id],
        moves: () => false,
        move: () => {},
        step: () => {},
        dropsBetween: () => true,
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
