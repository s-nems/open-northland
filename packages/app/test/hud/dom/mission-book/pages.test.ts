import type { HypertextBlock, HypertextPicture, HypertextUserIcon } from '@open-northland/data';
import type { BookBlock } from '@open-northland/map-format';
import type { MissionGoal } from '@open-northland/world/game/map/mission-brief';
import { flowMarkup } from '@open-northland/world-view/mission-book/markup';
import { pageSegments } from '@open-northland/world-view/mission-book/page-segments';
import type { UserIconBox } from '@open-northland/world-view/mission-book/user-icons';
import { describe, expect, it } from 'vitest';
import { GoalMarks, SlipReadClock, slipRows } from '../../../../src/hud/dom/mission-book/goal-marks.js';
import { turnPage } from '../../../../src/hud/dom/mission-book/paging.js';

/** The mission book's pure parts: how a page is read into segments, how its text is paged, and which
 *  goal changes it and the goal slip mark. */

const PORTRAIT: HypertextPicture = { kind: 'picture', file: 'aa.png', width: 164, height: 136 };
const VIEW_ICON: HypertextUserIcon = [1, 40, 60, 0];
const VIEW: HypertextBlock = { kind: 'icons', icons: [VIEW_ICON] };

function goal(key: string, state: MissionGoal['state'], text = `Goal ${key}`): MissionGoal {
  return { key, text, emphasis: false, rule: 'authored', state };
}

describe('pageSegments', () => {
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

  it('keeps a goal, hint or note label in the text, where a name before a colon speaks', () => {
    const lines = [
      'Obiettivo: costruisci.',
      'WSKAZÓWKA: Zapisz grę.',
      'Aber Vorsicht: Kühe!',
      'Pan Proszak: Idę.',
    ];
    const page = pageSegments(lines.map((text): HypertextBlock => ({ kind: 'text', style: 'body', text })));
    expect(page.segments.map((s) => [s.kind, 'text' in s ? s.text : null])).toEqual([
      ['para', 'Obiettivo: costruisci.'],
      ['para', 'WSKAZÓWKA: Zapisz grę.'],
      ['para', 'Aber Vorsicht: Kühe!'],
      ['speech', 'Idę.'],
    ]);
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
});

describe('paging', () => {
  it('turns through the spreads, across chapters, and stops at the book`s ends', () => {
    expect(turnPage({ chapter: 0, spread: 0 }, 1, 2, 3)).toEqual({ chapter: 0, spread: 1 });
    expect(turnPage({ chapter: 0, spread: 1 }, 1, 2, 3)).toEqual({ chapter: 1, spread: 0 });
    expect(turnPage({ chapter: 1, spread: 0 }, -1, 2, 3)).toEqual({ chapter: 0, spread: 'last' });
    expect(turnPage({ chapter: 0, spread: 0 }, -1, 2, 3)).toBeNull();
    expect(turnPage({ chapter: 2, spread: 1 }, 1, 2, 3)).toBeNull();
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
});

describe('SlipReadClock', () => {
  const READ_MS = 1000;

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
});
