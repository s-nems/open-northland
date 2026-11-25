// @vitest-environment jsdom
import type { Finding, ProblemRow, ProblemSection } from '@open-northland/editor/check';
import { STAGES, type StageId } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import { createProblemList, type ProblemListEvents } from '../../../../src/entries/editor/check/list.js';
import { stageMark } from '../../../../src/entries/editor/shell/marks.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

function finding(cell: number): Finding {
  return {
    check: 'terrain.unknownMaterial',
    subject: { subMap: null, thing: { kind: 'cell', cell } },
    message: { key: 'test.row', params: {} },
    fix: { key: `test.fix${cell}`, params: {} },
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

const IDLE: ProblemListEvents = { mark: () => {}, fix: () => {}, setIntended: () => {}, step: () => {} };

async function listOf(rows: ProblemRow[] | null, events: Partial<ProblemListEvents> = {}) {
  const words = await loadEditorMessages('pol');
  const list = createProblemList(words, { ...IDLE, ...events });
  document.body.append(list.element);
  list.show(rows, null);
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
    const headings = [...document.querySelectorAll('.on-section')].map((heading) => heading.textContent);
    expect(headings).toEqual([
      'Blokuje grę4',
      'Warto sprawdzić4',
      'Do zrobienia przed pierwszą grą1',
      'Zamierzone1',
    ]);
  });

  it('folds equal findings into a counted row that unfolds into a link to each fix', async () => {
    const fixed: [number, number][] = [];
    await listOf([row('warning', 'terrain', 'lava', [finding(4), finding(9)])], {
      fix: (index, at) => fixed.push([index, at]),
    });
    expect(document.querySelector('.editor-check__row .editor-mark')?.textContent).toBe('2');
    expect(document.querySelector('.editor-check__row .on-button--primary')).toBeNull();
    expect(buttonNamed('test.fix4')?.closest('[hidden]')).not.toBeNull();
    const fold = buttonNamed('Pokaż każdą (2)');
    fold?.click();
    expect(buttonNamed('test.fix4')?.closest('[hidden]')).toBeNull();
    buttonNamed('test.fix9')?.click();
    expect(fixed).toEqual([[0, 1]]);
    expect(buttonNamed('Tak ma być (wszystkie)')).toBeDefined();
  });

  it('keeps the keyboard on a warning marked intended, now in its new section', async () => {
    const lava = row('warning', 'terrain', 'lava');
    const steep = row('warning', 'terrain', 'steep');
    const list = await listOf([lava, steep], {
      setIntended: (index, intended) => {
        expect([index, intended]).toEqual([0, true]);
        list.show([steep, { ...lava, section: 'intended' }], null);
      },
    });
    const toggle = buttonNamed('Tak ma być');
    toggle?.focus();
    toggle?.click();
    const focused = document.activeElement;
    expect(focused?.textContent).toBe('Cofnij oznaczenie');
    expect(focused?.closest('.editor-check__list')?.getAttribute('data-section')).toBe('intended');
  });

  it('says so while no check runs, and walks nothing in an empty list', async () => {
    const list = await listOf(null);
    expect(document.querySelector<HTMLElement>('.editor-check__stepper')?.hidden).toBe(true);
    expect(document.querySelector('.editor-stage__note')?.textContent).toContain(
      'Sprawdzanie mapy jeszcze powstaje',
    );
    list.show([], null);
    expect(document.querySelector('.editor-check__position')?.textContent).toBe('brak problemów');
    expect(buttonNamed('Następny')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('.editor-check__clear')?.textContent).toBe(
      'Nic do poprawy. Mapa jest gotowa do gry.',
    );
  });
});
