// @vitest-environment jsdom
import type { Finding, ProblemRow, ProblemSection, ProblemStage } from '@open-northland/editor/check';
import { STAGES } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { createProblemList, type ListState, type ProblemListEvents } from '../../src/check/list.js';
import { rowSentence } from '../../src/check/sentence.js';
import { stageMark } from '../../src/shell/marks.js';
import { editorWordsWithFold } from '../support/editor-words.js';

const NO_SEATS = { number: (seat: number) => seat, name: () => undefined, editor: false };

function finding(cell: number, fix: string | null = `fix${cell}`): Finding {
  return {
    check: 'terrain.unknownMaterial',
    subject: { subMap: null, thing: { kind: 'cell', cell } },
    message: { key: 'test.row', params: {} },
    fix: fix === null ? null : { label: { key: `test.${fix}`, params: {} }, to: { kind: 'players' } },
  };
}

function row(
  section: ProblemSection,
  stage: ProblemStage,
  name: string,
  findings = [finding(0)],
): ProblemRow {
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

const rowsOf = (section: ProblemSection, stage?: ProblemStage): Element[] =>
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
      const { state, count } = stageMark(stage, rows);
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

  it('names a tool panel row by its panel title', async () => {
    const words = await editorWordsWithFold();
    await listOf([row('blocks', 'items', 'badItem', [finding(0, null)])]);
    const stage = rowsOf('blocks', 'items')[0]?.querySelector('small');
    expect(stage?.textContent).toBe(formatMessage(words.check.stage, { stage: words.items.title }));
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

  it('shows at most a hundred links of a folded row and says how many more the walk steps through', async () => {
    const many = Array.from({ length: 105 }, (_, at) => finding(at));
    await listOf([row('warning', 'terrain', 'lava', many)]);
    buttonNamed('Pokaż każdą (105)')?.click();
    const fold = document.querySelector('.editor-check__fold');
    expect([fold?.querySelectorAll('button').length, fold?.lastElementChild?.textContent]).toEqual([
      100,
      'I jeszcze 5: przejdź po nich klawiszem F4 albo przyciskiem „Następny”.',
    ]);
  });
});
