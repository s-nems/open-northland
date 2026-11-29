import { BriefingDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { type BlockAt, commitTextEdit, setBlockMove, type TextEdit } from '../../src/texts/index.js';
import { textsFixture } from '../fixtures/texts.js';

function opened(): { model: MapModel; history: ReturnType<typeof createHistory> } {
  const { map } = textsFixture();
  return { model: openMapModel(map), history: createHistory() };
}

function made(edit: TextEdit | null): TextEdit {
  if (edit === null) throw new Error('nothing made');
  return edit;
}

const at = (block: number, page: 'pg1' | 'pg2'): BlockAt => ({ subMap: null, page, at: block, lead: 'pol' });
const convertedOf = (model: MapModel) => {
  const page = model.main.briefing.pages.find((each) => each.id === 'pg2');
  return page !== undefined && 'converted' in page ? page.converted : {};
};

describe('the moves of the game view on a page', () => {
  it('adds a move to a converted page and retargets it in every language laid alike, each one undo step', () => {
    const { model, history } = opened();
    const before = convertedOf(model).pol?.length ?? 0;
    commitTextEdit(
      model,
      history,
      made(setBlockMove(model, at(1, 'pg2'), { kind: 'node', hx: 40, hy: 12 }, true)),
    );
    const move = { kind: 'callback', args: [1000, 40, 12] };
    expect([convertedOf(model).pol?.[1], convertedOf(model).eng?.[1]]).toEqual([move, move]);
    expect(convertedOf(model).pol).toHaveLength(before + 1);
    commitTextEdit(
      model,
      history,
      made(setBlockMove(model, at(1, 'pg2'), { kind: 'group', group: 'vehicle', id: 7 }, false)),
    );
    expect(convertedOf(model).eng?.[1]).toEqual({ kind: 'callback', args: [1002, 7, 0] });
    expect(history.nextUndo?.name.key).toBe('texts.steps.pageMove');
    expect(BriefingDocument.safeParse(model.main.briefing).success).toBe(true);
    history.undo();
    expect(convertedOf(model).eng?.[1]).toEqual(move);
  });

  it('changes only a move, and puts none on an editor page', () => {
    const { model } = opened();
    expect(setBlockMove(model, at(0, 'pg2'), { kind: 'node', hx: 1, hy: 1 }, false)).toBeNull();
    expect(setBlockMove(model, at(0, 'pg1'), { kind: 'node', hx: 1, hy: 1 }, true)).toBeNull();
  });
});
