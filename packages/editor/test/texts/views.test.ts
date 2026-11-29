import type { HypertextBlock } from '@open-northland/data';
import { BriefingDocument, type Page, type ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import {
  type BlockAt,
  commitTextEdit,
  groupViewsGone,
  setBlockView,
  type TextEdit,
} from '../../src/texts/index.js';
import { textsFixture } from '../fixtures/texts.js';

/** The fixture's people group `g1`, known to the game as number 200. */
const GROUP = 'g1';
const NUMBER = 200;

function opened(): { model: MapModel; history: ReturnType<typeof createHistory> } {
  const { map } = textsFixture();
  return { model: openMapModel(map), history: createHistory() };
}

function made(edit: TextEdit | 'severalViews' | null): TextEdit {
  if (edit === null || edit === 'severalViews') throw new Error('nothing made');
  return edit;
}

const at = (block: number, page: 'pg1' | 'pg2'): BlockAt => ({ subMap: null, page, at: block, lead: 'pol' });
const pageOf = (model: MapModel, id: string) => model.main.briefing.pages.find((each) => each.id === id);
const layoutOf = (model: MapModel) => {
  const page = pageOf(model, 'pg1');
  return page !== undefined && 'layout' in page ? page.layout : [];
};
const convertedOf = (model: MapModel) => {
  const page = pageOf(model, 'pg2');
  return page !== undefined && 'converted' in page ? page.converted : {};
};

describe('the map views of a page', () => {
  it('adds a view to an editor page and changes what it shows, each one undo step', () => {
    const { model, history } = opened();
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(2, 'pg1'), { kind: 'node', hx: 40, hy: 12 }, true)),
    );
    expect(layoutOf(model)[2]).toEqual({ kind: 'view', shows: { kind: 'node', hx: 40, hy: 12 } });
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(2, 'pg1'), { kind: 'figure', group: GROUP }, false)),
    );
    expect(layoutOf(model)[2]).toEqual({ kind: 'view', shows: { kind: 'figure', group: GROUP } });
    expect(BriefingDocument.safeParse(model.main.briefing).success).toBe(true);
    history.undo();
    expect(layoutOf(model)[2]).toEqual({ kind: 'view', shows: { kind: 'node', hx: 40, hy: 12 } });
    // A view is changed only where one stands.
    expect(setBlockView(model, at(0, 'pg1'), { kind: 'human', group: GROUP }, false)).toBeNull();
  });

  it('holds a converted page`s view as the original pages do, a person by his group`s number, in every language laid alike', () => {
    const { model, history } = opened();
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(1, 'pg2'), { kind: 'human', group: GROUP }, true)),
    );
    const row = { kind: 'icons', icons: [[2, NUMBER, 0, 0]], align: 'center' };
    expect(convertedOf(model).pol?.[1]).toEqual(row);
    expect(convertedOf(model).eng?.[1]).toEqual(row);
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(1, 'pg2'), { kind: 'node', hx: 3, hy: 4 }, false)),
    );
    expect(convertedOf(model).eng?.[1]).toEqual({ ...row, icons: [[1, 3, 4, 0]] });
    // The game finds a person by the number of a people group of the page's map alone.
    expect(setBlockView(model, at(1, 'pg2'), { kind: 'human', group: 'g404' }, false)).toBeNull();
    // English holding a row of several views in its place keeps it, and the edit says why it made none.
    const page = pageOf(model, 'pg2');
    if (page === undefined || !('converted' in page)) throw new Error('the fixture`s page pg2 is converted');
    const several: HypertextBlock = {
      kind: 'icons',
      icons: [
        [1, 3, 4, 0],
        [0, NUMBER, 0, 0],
      ],
      align: 'center',
    };
    const eng = (page.converted.eng ?? []).map((block, at) => (at === 1 ? several : block));
    const pages = model.main.briefing.pages.map(
      (each): Page => (each.id === 'pg2' ? { ...page, converted: { ...page.converted, eng } } : each),
    );
    model.setDocument(null, 'briefing', { ...model.main.briefing, pages }, []);
    expect(setBlockView(model, at(1, 'pg2'), { kind: 'figure', group: GROUP }, false)).toBe('severalViews');
  });

  it('takes off with a deleted people group every view of its person, and none while another group keeps its number', () => {
    const { model, history } = opened();
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(0, 'pg1'), { kind: 'human', group: GROUP }, true)),
    );
    commitTextEdit(
      model,
      history,
      made(setBlockView(model, at(0, 'pg1'), { kind: 'node', hx: 1, hy: 2 }, true)),
    );
    const briefing = model.main.briefing;
    const converted: BriefingDocument['pages'][number] = {
      id: 'pg2',
      label: 'Stara strona',
      converted: {
        pol: [
          { kind: 'icons', icons: [[2, NUMBER, 0, 0]], align: 'center' },
          {
            kind: 'icons',
            icons: [
              [0, NUMBER, 0, 0],
              [0, 5, 0, 0],
            ],
            align: 'center',
          },
        ],
        eng: [{ kind: 'icons', icons: [[0, NUMBER, 0, 0]], align: 'center' }],
      },
    };
    const pages = briefing.pages.map((page) => (page.id === 'pg2' ? converted : page));
    model.setDocument(null, 'briefing', { ...briefing, pages }, []);
    const group = model.main.script.groups.find((each) => each.id === GROUP);
    if (group === undefined) throw new Error('the fixture names group g1');

    const gone = groupViewsGone(model, null, group);
    // The editor page's one view, and the converted page's two Polish ones, the English one among them.
    expect(gone?.count).toBe(3);
    commitTextEdit(model, history, made(gone?.edit ?? null));
    expect(layoutOf(model)[0]).toEqual({ kind: 'view', shows: { kind: 'node', hx: 1, hy: 2 } });
    expect(layoutOf(model).some((block) => block.kind === 'view' && block.shows.kind !== 'node')).toBe(false);
    expect(convertedOf(model)).toEqual({
      pol: [{ kind: 'icons', icons: [[0, 5, 0, 0]], align: 'center' }],
      eng: [],
    });

    const twin: ScriptDocument['groups'][number] = { ...group, id: 'g2', label: 'Bliźniak' };
    model.setDocument(
      null,
      'script',
      { ...model.main.script, groups: [...model.main.script.groups, twin] },
      [],
    );
    expect(groupViewsGone(model, null, group)).toBeNull();
  });
});
