// @vitest-environment jsdom
import type { Finding, ProblemRow, ProblemSection } from '@open-northland/editor/check';
import { STAGES, type StageId } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createProblemList,
  type ListState,
  type ProblemListEvents,
} from '../../../../src/entries/editor/check/list.js';
import { rowSentence } from '../../../../src/entries/editor/check/sentence.js';
import { stageMark } from '../../../../src/entries/editor/shell/marks.js';
import { editorWordsWithFold } from '../../../support/editor-words.js';

const NO_SEATS = { number: (seat: number) => seat, name: () => undefined, editor: false };

function finding(cell: number, fix: string | null = `fix${cell}`): Finding {
  return {
    check: 'terrain.unknownMaterial',
    subject: { subMap: null, thing: { kind: 'cell', cell } },
    message: { key: 'test.row', params: {} },
    fix: fix === null ? null : { label: { key: `test.${fix}`, params: {} }, to: { kind: 'players' } },
  };
}

function row(section: ProblemSection, stage: StageId, name: string, findings = [finding(0)]): ProblemRow {
  return {
    section,
    check: 'terrain.unknownMaterial',
    stage,
    message: { key: `test.${name}`, params: {} },
    findings,
    blocksPlay: section === 'blocks',
  };
}

const IDLE: Omit<ProblemListEvents, 'sentence'> = {
  mark: () => {},
  fix: () => {},
  placed: () => false,
  show: () => {},
  setIntended: () => {},
  step: () => {},
};
const STILL: ListState = { notes: [], current: null, position: '', walkable: true };

async function listOf(rows: ProblemRow[], events: Partial<ProblemListEvents> = {}, state = STILL) {
  const words = await editorWordsWithFold();
  const sentence = (shown: ProblemRow) => rowSentence(words, shown, NO_SEATS);
  const list = createProblemList(words, { ...IDLE, sentence, ...events });
  document.body.append(list.element);
  list.show(rows, state);
  return list;
}

const rowsOf = (section: ProblemSection, stage?: StageId): Element[] =>
  [...document.querySelectorAll(`.editor-check__list[data-section="${section}"] > li`)].filter(
    (item) => stage === undefined || (item as HTMLElement).dataset.stage === stage,
  );
const buttonNamed = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find((node) => node.textContent === name);

afterEach(() => {
  document.body.replaceChildren();
});

describe('the problem list', () => {
  it("counts on every stage tab exactly the list's rows of that stage, and shows every refusal at once", async () => {
    const rows = [
      row('blocks', 'players', 'noSeat'),
      row('blocks', 'players', 'noUnit'),
      row('blocks', 'rules', 'brokenLine'),
      row('blocks', 'texts', 'missingPage'),
      row('warning', 'players', 'noIron'),
      row('warning', 'terrain', 'steep'),
      row('warning', 'terrain', 'lava', [finding(1), finding(2), finding(3)]),
      row('warning', 'objects', 'fishOnLand'),
      row('todo', 'texts', 'description'),
      row('intended', 'objects', 'lonelyTree'),
    ];
    await listOf(rows);
    expect(rowsOf('blocks')).toHaveLength(4);
    for (const stage of STAGES) {
      const { state, count } = stageMark(stage, rows, true);
      const own = (section: ProblemSection) => rowsOf(section, stage === 'check' ? undefined : stage).length;
      if (state === 'blocking') expect(count).toBe(own('blocks'));
      else if (state === 'warnings') expect([count, own('blocks')]).toEqual([own('warning'), 0]);
      else expect([own('blocks'), own('warning')]).toEqual([0, 0]);
    }
    const headings = [...document.querySelectorAll('.on-section')].map((heading) => [
      heading.querySelector('.editor-check__title')?.textContent,
      heading.querySelector('.editor-check__count')?.textContent,
      heading.getAttribute('aria-label'),
    ]);
    expect(headings).toEqual([
      ['Blokuje grę', '4', 'Blokuje grę: 4'],
      ['Warto sprawdzić', '4', 'Warto sprawdzić: 4'],
      ['Do zrobienia przed pierwszą grą', '1', 'Do zrobienia przed pierwszą grą: 1'],
      ['Zamierzone', '1', 'Zamierzone: 1'],
    ]);
  });

  it('counts a folded row in its sentence and links each finding that leads somewhere', async () => {
    const fixed: [number, number][] = [];
    const fold = row('warning', 'terrain', 'lava', [finding(4), finding(5, null), finding(9)]);
    await listOf([fold], { fix: (index, at) => fixed.push([index, at]) });
    expect(document.querySelector('.editor-check__text span')?.textContent).toBe('3 pola z lawą.');
    expect(document.querySelector('.editor-check__row .editor-mark')?.textContent).toBe('');
    expect(document.querySelector('.editor-check__row .on-button--primary')).toBeNull();
    expect(buttonNamed('test.fix4')?.closest('[hidden]')).not.toBeNull();
    buttonNamed('Pokaż każdą (2)')?.click();
    expect(buttonNamed('test.fix4')?.closest('[hidden]')).toBeNull();
    buttonNamed('test.fix9')?.click();
    expect(fixed).toEqual([[0, 2]]);
    expect(buttonNamed('Tak ma być (wszystkie)')).toBeDefined();
  });

  it('hands the keyboard to a marked row that leads nowhere, so its sentence is read', async () => {
    const list = await listOf(
      [row('blocks', 'players', 'troll', [finding(0, null)])],
      {},
      {
        ...STILL,
        current: { index: 0, finding: 0 },
      },
    );
    list.focusCurrent();
    expect(document.activeElement).toBe(rowsOf('blocks')[0]);
  });

  it('opens a folded row while the walk stands on it, its finding current', async () => {
    const fold = row('intended', 'terrain', 'lava', [finding(4), finding(9)]);
    await listOf([fold], {}, { notes: [], current: { index: 0, finding: 1 }, position: '', walkable: false });
    expect(buttonNamed('test.fix9')?.closest('[hidden]')).toBeNull();
    expect(buttonNamed('test.fix9')?.getAttribute('aria-current')).toBe('true');
    expect(buttonNamed('Cofnij oznaczenie (wszystkie)')).toBeDefined();
  });

  it('offers „Pokaż na mapie” on a row with a place, before its fix, which stays the main button', async () => {
    const shown: number[] = [];
    await listOf([row('warning', 'terrain', 'lonely', [finding(3, null)])], {
      placed: () => true,
      show: (index) => shown.push(index),
    });
    document.querySelector<HTMLButtonElement>('.editor-check__row .editor-show-on-map')?.click();
    expect(shown).toEqual([0]);
  });

  it('gives a finding that leads nowhere no main button, and still „Tak ma być”', async () => {
    await listOf([row('warning', 'terrain', 'lonely', [finding(3, null)])]);
    expect(document.querySelector('.editor-check__row .on-button--primary')).toBeNull();
    expect(buttonNamed('Tak ma być')).toBeDefined();
  });

  it('after „Tak ma być” keeps the keyboard in the section: the next row, the previous, then the moved one', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) =>
      row('warning', 'terrain', name, [finding(0, `fix-${name}`)]),
    );
    if (a === undefined || b === undefined || c === undefined) throw new Error('rows');
    let rows: ProblemRow[] = [a, b, c];
    const moved = (target: ProblemRow, section: ProblemSection): ProblemRow[] =>
      rows.map((each) => (each === target ? { ...each, section } : each));
    const list = await listOf(rows, {
      setIntended(index, intended) {
        const target = rows[index];
        if (target === undefined) throw new Error('row');
        rows = moved(target, intended ? 'intended' : 'warning');
        list.show(rows, STILL);
      },
    });
    const press = (name: string): string | null | undefined => {
      const toggle = [
        ...document.querySelectorAll<HTMLButtonElement>(`.editor-check__list[data-section="warning"] button`),
      ].find(
        (node) =>
          node.closest('li')?.querySelector('.on-button--primary')?.textContent === name &&
          node.textContent === 'Tak ma być',
      );
      toggle?.focus();
      toggle?.click();
      return document.activeElement?.textContent;
    };
    expect(press('test.fix-a')).toBe('test.fix-b');
    expect(press('test.fix-c')).toBe('test.fix-b');
    expect(press('test.fix-b')).toBe('Cofnij oznaczenie');
    expect(document.activeElement?.closest('li')?.querySelector('.on-button--primary')?.textContent).toBe(
      'test.fix-b',
    );
  });

  it('shows at most a hundred links of a folded row and says how many more the walk steps through', async () => {
    const many = Array.from({ length: 105 }, (_, at) => finding(at));
    await listOf([row('warning', 'terrain', 'lava', many)]);
    buttonNamed('Pokaż każdą (105)')?.click();
    const fold = document.querySelector('.editor-check__fold');
    expect([fold?.querySelectorAll('button').length, fold?.lastElementChild?.textContent]).toEqual([
      100,
      'I jeszcze 5: przejdź po nich klawiszem F8 albo przyciskiem „Następny”.',
    ]);
  });

  it('walks nothing with only intended rows left', async () => {
    const list = await listOf([], {}, { notes: [], current: null, position: '', walkable: false });
    list.show([row('intended', 'objects', 'lonelyTree')], {
      notes: [],
      current: null,
      position: 'brak problemów',
      walkable: false,
    });
    expect(document.querySelector('.editor-check__position')?.textContent).toBe('brak problemów');
    expect(buttonNamed('Następny')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('.editor-check__clear')?.textContent).toBe(
      'Nic do poprawy. Mapa jest gotowa do gry.',
    );
    expect(rowsOf('intended')).toHaveLength(1);
  });
});
