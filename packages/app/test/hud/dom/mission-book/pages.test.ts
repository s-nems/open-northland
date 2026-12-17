import type {
  HypertextBlock,
  HypertextParagraph,
  HypertextPicture,
  HypertextUserIcon,
} from '@open-northland/data';
import type { BookBlock } from '@open-northland/map-format';
import type { MissionGoal } from '@open-northland/world/game/map/mission-brief';
import { flowMarkup, roman } from '@open-northland/world-view/mission-book/markup';
import {
  displayTitle,
  openingWords,
  pageSegments,
} from '@open-northland/world-view/mission-book/page-segments';
import type { UserIconBox } from '@open-northland/world-view/mission-book/user-icons';
import { describe, expect, it } from 'vitest';
import {
  GoalMarks,
  goalLists,
  openGoalCount,
  SlipReadClock,
  slipRows,
} from '../../../../src/hud/dom/mission-book/goal-marks.js';
import { columnCount, spreadCount, turnPage } from '../../../../src/hud/dom/mission-book/paging.js';

/** The mission book's pure parts: how a page is read into segments, how its text is paged, and which
 *  goal changes it and the goal slip mark. */

const PORTRAIT: HypertextPicture = { kind: 'picture', file: 'aa.png', width: 164, height: 136 };
const VIEW_ICON: HypertextUserIcon = [1, 40, 60, 0];
const VIEW: HypertextBlock = { kind: 'icons', icons: [VIEW_ICON] };

function goal(key: string, state: MissionGoal['state'], text = `Goal ${key}`): MissionGoal {
  return { key, text, emphasis: false, rule: 'authored', state };
}

describe('pageSegments', () => {
  it('reads on past a paragraph without words: the gap around it stays one, and no heading takes an emptied title`s place', () => {
    const body = (text: string): HypertextBlock => ({ kind: 'text', style: 'body', text });
    const gap: HypertextBlock = { kind: 'blank', lines: 2 };
    const whole = pageSegments([body('Jeden.'), gap, body('Dwa.')]);
    const parted = pageSegments([body('Jeden.'), gap, body(' '), body('Dwa.')]);
    expect(parted.segments).toEqual(whole.segments);
    // Each segment names the block that set it.
    expect([whole.from, parted.from]).toEqual([
      [0, 2],
      [0, 3],
    ]);
    expect(whole.segments.at(-1)?.space).toBe('wide');
    const headed = pageSegments([
      { kind: 'text', style: 'title', text: '' },
      { kind: 'text', style: 'title', text: 'Targ' },
      body('Tekst.'),
    ]);
    expect([headed.title, headed.titleFrom]).toEqual([null, 0]);
    expect(headed.segments[0]).toMatchObject({ kind: 'heading', text: 'Targ' });
  });

  it('takes the first title as the page title and reads the rest as the author set it', () => {
    const blocks: HypertextBlock[] = [
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'title', text: ' AL-MUKALLAH ', align: 'center' },
      { kind: 'text', style: 'body', text: 'Przed nami miasto.' },
      VIEW,
      { kind: 'icons', icons: [[2, 7, 0, 0]] },
      { kind: 'text', style: 'title', text: 'Targ' },
      { kind: 'text', style: 'body', text: 'Ares: Idziemy dalej.' },
      PORTRAIT,
      { kind: 'text', style: 'body', text: '„Witajcie w mieście!”' },
      { kind: 'text', style: 'body', text: 'SIEDEM CUDÓW', align: 'center', link: 'mythology_00' },
      { kind: 'text', style: 'body', text: '~ by Autor ~' },
    ];
    const page = pageSegments(blocks);
    expect(page.title).toBe('AL-MUKALLAH');
    expect(page.segments).toEqual([
      { kind: 'para', text: 'Przed nami miasto.', align: 'left', tone: null, link: null },
      { kind: 'icons', icons: [VIEW_ICON, [2, 7, 0, 0]] },
      { kind: 'heading', text: 'Targ', space: 'tight' },
      { kind: 'speech', speaker: 'Ares', text: 'Idziemy dalej.', portrait: null, space: 'tight' },
      { kind: 'speech', speaker: null, text: 'Witajcie w mieście!', portrait: PORTRAIT },
      {
        kind: 'para',
        text: 'SIEDEM CUDÓW',
        align: 'center',
        tone: null,
        link: 'mythology_00',
        space: 'tight',
      },
      { kind: 'signature', text: 'by Autor', space: 'tight' },
    ]);
  });

  it('sets a paragraph whose page states its role by that role alone, never by its words', () => {
    const blocks: BookBlock[] = [
      { kind: 'text', style: 'body', text: 'by the river', role: 'prose' },
      { kind: 'text', style: 'body', text: 'Uwaga: wróg nadchodzi', role: 'prose' },
      { kind: 'text', style: 'body', text: 'Płyniemy.', role: 'speech', speaker: 'Eryk' },
      { kind: 'text', style: 'body', text: 'Cisza.', role: 'speech', speaker: '' },
      { kind: 'text', style: 'body', text: 'Mapę zrobił Eryk', role: 'signature' },
    ];
    const page = pageSegments(blocks);
    expect(page.segments).toEqual([
      { kind: 'para', text: 'by the river', align: 'left', tone: null, link: null },
      { kind: 'para', text: 'Uwaga: wróg nadchodzi', align: 'left', tone: null, link: null, space: 'tight' },
      { kind: 'speech', speaker: 'Eryk', text: 'Płyniemy.', portrait: null, space: 'tight' },
      { kind: 'speech', speaker: '', text: 'Cisza.', portrait: null, space: 'tight' },
      { kind: 'signature', text: 'Mapę zrobił Eryk', space: 'tight' },
    ]);
    const context = { pictureUrl: (file: string) => file, iconBox: () => null, showOnMap: '', views: [] };
    const markup = flowMarkup(page, context);
    expect(markup).toContain('<b class="on-book__who">Eryk</b>Płyniemy.');
    expect(markup).toContain('<p>Cisza.</p>');
  });

  it('sets a red title as a solemn heading after a section gap', () => {
    const page = pageSegments([
      { kind: 'text', style: 'title', text: 'FORTECA' },
      { kind: 'text', style: 'body', text: 'Opowieść.' },
      { kind: 'blank', lines: 2 },
      { kind: 'text', style: 'title', text: 'RAGNARÖK', color: 'red' },
    ]);
    expect(page.segments.at(-1)).toEqual({ kind: 'heading', text: 'RAGNARÖK', tone: 'red', space: 'wide' });
    const context = { pictureUrl: (file: string) => file, iconBox: () => null, showOnMap: '', views: [] };
    expect(flowMarkup(page, context)).toContain(
      '<h4 class="on-book__sub on-book__sub--red on-book__space--wide">RAGNARÖK</h4>',
    );
  });

  it('draws nothing for a picture the map`s copy does not hold', () => {
    const page = pageSegments([
      { kind: 'text', style: 'body', text: 'Opowieść.' },
      { kind: 'picture', file: '0123456789abcdef.png', width: 300, height: 200 },
    ]);
    const markup = flowMarkup(page, {
      pictureUrl: () => null,
      iconBox: () => null,
      showOnMap: '',
      views: [],
    });
    expect(markup).not.toContain('<img');
    expect(markup).not.toContain('<figure');
  });

  it("keeps the author's empty lines, ink and justified lines", () => {
    const text = (t: string, more: Partial<HypertextParagraph> = {}): HypertextBlock => ({
      kind: 'text',
      style: 'body',
      text: t,
      ...more,
    });
    const page = pageSegments([
      text('Jeden.'),
      text('Zaraz pod nim.'),
      { kind: 'blank', lines: 1 },
      text('Nowy akapit.', { align: 'justify' }),
      { kind: 'blank', lines: 3 },
      text('Nowa część.', { color: 'red' }),
      { kind: 'blank', lines: 1 },
      text('Przygaszone.', { color: 'dimmed' }),
      text('Białe.', { color: 'white' }),
    ]);
    expect(
      page.segments.map((s) => (s.kind === 'para' ? [s.text, s.align, s.tone, s.space ?? null] : s.kind)),
    ).toEqual([
      ['Jeden.', 'left', null, null],
      ['Zaraz pod nim.', 'left', null, 'tight'],
      ['Nowy akapit.', 'justify', null, null],
      ['Nowa część.', 'left', 'red', 'wide'],
      ['Przygaszone.', 'left', 'dimmed', null],
      ['Białe.', 'left', null, 'tight'],
    ]);
  });

  it('gives an untitled page no title and keeps a picture without a quote after it', () => {
    const page = pageSegments([PORTRAIT, { kind: 'text', style: 'body', text: 'Bez cudzysłowu.' }]);
    expect(page.title).toBeNull();
    expect(page.segments.map((s) => s.kind)).toEqual(['picture', 'para']);
  });

  it('sets a mostly centred page flush left and keeps a few centred lines and links centred', () => {
    const para = (text: string, align?: 'center'): HypertextBlock =>
      align === undefined
        ? { kind: 'text', style: 'body', text }
        : { kind: 'text', style: 'body', text, align };
    const alignments = (blocks: HypertextBlock[]) =>
      pageSegments(blocks).segments.flatMap((s) => (s.kind === 'para' ? [s.align] : []));
    expect(alignments([para('Jeden.', 'center'), para('Dwa.', 'center'), para('Trzy.')])).toEqual([
      'left',
      'left',
      'left',
    ]);
    expect(alignments([para('Jeden.'), para('Dwa.'), para('Podpis ryciny', 'center')])).toEqual([
      'left',
      'left',
      'center',
    ]);
    const link: HypertextBlock = {
      kind: 'text',
      style: 'body',
      text: 'Kolos',
      align: 'center',
      link: 'm_03',
    };
    expect(alignments([para('Wstęp.', 'center'), link])).toEqual(['left', 'center']);
  });

  it('keeps each callback before the segment that follows it, taking no room between empty lines', () => {
    const page = pageSegments([
      { kind: 'callback', args: [1001, 5, 0] },
      { kind: 'text', style: 'title', text: 'NAPAD' },
      { kind: 'text', style: 'body', text: 'Pierwszy.' },
      { kind: 'blank', lines: 1 },
      { kind: 'callback', args: [1000, 7, 8] },
      { kind: 'blank', lines: 1 },
      { kind: 'text', style: 'body', text: 'Drugi.' },
      { kind: 'callback', args: [2000, 3, 0] },
    ]);
    expect(page.title).toBe('NAPAD');
    expect(page.segments.map((s) => ('space' in s ? s.space : undefined))).toEqual([undefined, 'wide']);
    expect(page.callbacks).toEqual([
      { before: 0, args: [1001, 5, 0] },
      { before: 1, args: [1000, 7, 8] },
      { before: 2, args: [2000, 3, 0] },
    ]);
  });

  it('names an untitled page in the contents by its opening words', () => {
    const page = pageSegments([
      { kind: 'text', style: 'body', text: 'Wreszcie dotarliśmy do brzegu, wodzu. Dalej!' },
    ]);
    expect(openingWords(page)).toBe('Wreszcie dotarliśmy do brzegu, wodzu…');
    expect(openingWords(pageSegments([VIEW]))).toBeNull();
  });
});

describe('displayTitle', () => {
  it('sets a title written in capitals in title case and leaves any other alone', () => {
    expect(displayTitle('BOSO PRZEZ ŚWIAT', 'pl')).toBe('Boso Przez Świat');
    expect(displayTitle('Powrót Gato', 'pl')).toBe('Powrót Gato');
  });

  it('sets a Russian title written in capitals in sentence case and leaves any other alone', () => {
    expect(displayTitle('КОЛОСС: ТАЙНЫЙ ХОД', 'ru')).toBe('Колосс: тайный ход');
    expect(displayTitle('«ДАР» ДЛЯ КОНУНГА. ДОРОГА ДОМОЙ', 'ru')).toBe('«Дар» для конунга. Дорога домой');
    expect(displayTitle('Висячие сады Семирамиды', 'ru')).toBe('Висячие сады Семирамиды');
    expect(displayTitle('THE LONG ROAD HOME', 'en')).toBe('The Long Road Home');
  });
});

describe('paging', () => {
  it('counts page columns and the spreads that show two of them', () => {
    expect(columnCount(348, 348, 60)).toBe(1);
    expect(columnCount(348 * 3 + 60 * 2, 348, 60)).toBe(3);
    expect(spreadCount(1)).toBe(1);
    expect(spreadCount(3)).toBe(2);
    expect(spreadCount(4)).toBe(2);
  });

  it('turns through the spreads, across chapters, and stops at the book`s ends', () => {
    expect(turnPage({ chapter: 0, spread: 0 }, 1, 2, 3)).toEqual({ chapter: 0, spread: 1 });
    expect(turnPage({ chapter: 0, spread: 1 }, 1, 2, 3)).toEqual({ chapter: 1, spread: 0 });
    expect(turnPage({ chapter: 1, spread: 0 }, -1, 2, 3)).toEqual({ chapter: 0, spread: 'last' });
    expect(turnPage({ chapter: 0, spread: 0 }, -1, 2, 3)).toBeNull();
    expect(turnPage({ chapter: 2, spread: 1 }, 1, 2, 3)).toBeNull();
  });

  it('numbers chapters in Roman numerals', () => {
    expect([1, 3, 4, 9, 14, 40].map(roman)).toEqual(['I', 'III', 'IV', 'IX', 'XIV', 'XL']);
  });
});

describe('GoalMarks', () => {
  it('marks nothing in the list a world starts with, then a goal that opens or is done', () => {
    const marks = new GoalMarks();
    expect(marks.observe([goal('0', 'open'), goal('1', 'idle')])).toBe(false);
    expect(marks.unread).toBe(false);
    expect(marks.observe([goal('0', 'done'), goal('1', 'open'), goal('2', 'open')])).toBe(true);
    expect([marks.markOf('0'), marks.markOf('1'), marks.markOf('2')]).toEqual(['done', 'new', 'new']);
  });

  it('drops the mark of a goal hidden again and costs nothing for the same list twice', () => {
    const marks = new GoalMarks();
    marks.observe([goal('0', 'idle')]);
    const opened = [goal('0', 'open')];
    marks.observe(opened);
    const version = marks.version;
    expect(marks.observe(opened)).toBe(false);
    expect(marks.observe([])).toBe(true);
    expect(marks.markOf('0')).toBeNull();
    expect(marks.version).toBeGreaterThan(version);
  });

  it('acknowledges only the goals shown in the expanded slip', () => {
    const marks = new GoalMarks();
    marks.observe([]);
    const goals = Array.from({ length: 5 }, (_, i) => goal(String(i), 'open'));
    marks.observe(goals);
    const { rows } = slipRows(goals, marks, 4);
    expect(marks.read(rows.map(({ goal }) => goal.key))).toBe(true);
    expect(marks.markOf('0')).toBeNull();
    expect(marks.markOf('4')).toBe('new');
    expect(marks.unread).toBe(true);
    marks.read();
    expect(marks.unread).toBe(false);
  });

  it('counts every change as read once the book opens', () => {
    const marks = new GoalMarks();
    marks.observe([goal('0', 'open')]);
    marks.observe([goal('0', 'done')]);
    expect(marks.snapshot().get('0')).toBe('done');
    expect(marks.read()).toBe(true);
    expect(marks.unread).toBe(false);
    expect(marks.read()).toBe(false);
  });
});

describe('SlipReadClock', () => {
  const READ_MS = 1000;

  it('reads a row once it has stood the read time on the slip, once', () => {
    const clock = new SlipReadClock(READ_MS);
    clock.shown(['0'], 0);
    clock.shown(['0', '1'], 400);
    expect(clock.due(999)).toEqual([]);
    expect(clock.due(1000)).toEqual(['0']);
    expect(clock.due(1400)).toEqual(['1']);
    expect(clock.due(5000)).toEqual([]);
  });

  it('restarts the clock of a row that left the slip or of a slip that folded', () => {
    const clock = new SlipReadClock(READ_MS);
    clock.shown(['0', '1'], 0);
    clock.shown(['1'], 600);
    clock.shown(['0', '1'], 700);
    expect(clock.due(1000)).toEqual(['1']);
    clock.clear();
    expect(clock.due(5000)).toEqual([]);
    clock.shown(['0'], 5000);
    expect(clock.due(5999)).toEqual([]);
    expect(clock.due(6000)).toEqual(['0']);
  });
});

describe('goal lists', () => {
  const goals = [goal('0', 'done'), goal('1', 'idle'), goal('2', 'open'), goal('3', 'open')];

  it('lists what is to do, open before not yet active, and what is done, without a total', () => {
    const { current, done } = goalLists(goals);
    expect(current.map((g) => g.key)).toEqual(['2', '3', '1']);
    expect(done.map((g) => g.key)).toEqual(['0']);
    expect(openGoalCount(goals)).toBe(2);
  });

  it('slips the goals just done, then the new open ones first, up to its rows', () => {
    const marks = new GoalMarks();
    marks.observe([goal('0', 'open'), goal('2', 'open'), goal('3', 'idle')]);
    marks.observe([goal('0', 'done'), goal('2', 'open'), goal('3', 'open')]);
    const { rows, more } = slipRows([goal('0', 'done'), goal('2', 'open'), goal('3', 'open')], marks, 1);
    expect(rows.map((r) => `${r.goal.key}:${r.mark}`)).toEqual(['0:done', '3:new']);
    expect(more).toBe(1);
  });
});

describe('flowMarkup', () => {
  const CARD_FILL = 0xc4c09f;
  const card = (target: UserIconBox['target']): string =>
    flowMarkup(pageSegments([VIEW]), {
      pictureUrl: (file) => file,
      iconBox: () => ({ w: 40, h: 60, target, focusX: 20, focusY: 50, soloFill: CARD_FILL }),
      showOnMap: 'Show on map',
      views: [],
    });

  it('marks each callback where it stands in the flow, by its index on the page', () => {
    const markup = flowMarkup(
      pageSegments([
        { kind: 'callback', args: [1001, 5, 0] },
        { kind: 'text', style: 'body', text: 'Tekst.' },
        { kind: 'callback', args: [1000, 7, 8] },
      ]),
      { pictureUrl: (file) => file, iconBox: () => null, showOnMap: 'Show on map', views: [] },
    );
    expect(markup.match(/data-callback="\d"|on-book__p\b/g)).toEqual([
      'data-callback="0"',
      'on-book__p',
      'data-callback="1"',
    ]);
  });

  it('opens only a paragraph long enough to wrap with the drop capital', () => {
    const opening = (text: string): string =>
      flowMarkup(pageSegments([{ kind: 'text', style: 'body', text }]), {
        pictureUrl: (file) => file,
        iconBox: () => null,
        showOnMap: 'Show on map',
        views: [],
      });
    expect(opening('Za 20 baryłek miodu drwal oswoił nam pięć niedźwiedzi')).not.toContain(
      'on-book__p--first',
    );
    expect(opening('W celi znaleźliśmy osłabionego Thraina. '.repeat(3))).toContain('on-book__p--first');
    for (const start of ['- "Czekaliśmy na was, bohaterowie!"', '– "We waited for you!"', '„Witajcie!”']) {
      const text = `${start} ${'Strażnicy czekali przy wejściu. '.repeat(4)}`;
      const markup = opening(text);
      expect(markup).not.toContain('on-book__p--first');
      expect(markup).toContain(text.trim().replaceAll('"', '&quot;'));
    }
  });

  it('moves the map only from the pin, never from a click on the picture', () => {
    const map = flowMarkup(pageSegments([VIEW]), {
      pictureUrl: (file) => file,
      iconBox: () => ({ w: 120, h: 80, target: { kind: 'entity', ref: 7 }, focusX: 60, focusY: 40 }),
      showOnMap: 'Show on map',
      views: [],
    });
    expect(map).toMatch(/<span class="on-book__view" data-view="0">.*<button[^>]* data-go="0"/);
    expect(map).not.toMatch(/<button[^>]*on-book__view/);
    expect(card({ kind: 'entity', ref: 7 })).toContain('data-go="0"');
    expect(card(null)).not.toContain('data-go');
  });

  it('sets a film`s poster where its picture stands as a play button, or with a note where the copy lacks the film', () => {
    // A narrow poster is no portrait, and a quote after it no speaker's line.
    const poster: BookBlock = { ...PORTRAIT, film: 'f00d' };
    const page = pageSegments([poster, { kind: 'text', style: 'body', text: '„Witajcie!”' }]);
    expect(page.segments.map((s) => s.kind)).toEqual(['picture', 'para']);
    const shown = (note: string | null): string =>
      flowMarkup(page, {
        pictureUrl: (file) => file,
        iconBox: () => null,
        showOnMap: '',
        views: [],
        film: (id) => ({ id, name: 'Play video: Intro', note }),
      });
    const playable = shown(null);
    // The size the book draws a picture of the poster's sides at: 1.25 times them.
    expect(playable).toMatch(
      /<button type="button" class="on-book__film" data-film="f00d" aria-label="Play video: Intro"><span class="on-book__plate on-book__plate--film"><img class="on-book__img" src="aa.png" width="205" height="170"/,
    );
    expect(playable).not.toContain('portrait');
    const lacking = shown('No video here.');
    expect(lacking).not.toContain('<button');
    expect(lacking).toContain('<figcaption class="on-book__film-note">No video here.</figcaption>');
  });

  it('leaves a figure card clear over its hole, where the renderer paints the fill, and fills a card without one', () => {
    expect(card({ kind: 'entity', ref: 7 })).not.toContain('background:');
    expect(card(null)).toContain('background:#c4c09f');
  });
});
