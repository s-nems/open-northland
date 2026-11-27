import { STAGES } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import {
  addressedStage,
  asksToPlay,
  cameBack,
  OPENING_STAGE,
  openingSearch,
  withoutAsking,
  withStage,
} from '../../../src/entries/editor/address.js';
import {
  editorEntry,
  editorReturnEntry,
  editorReturnOf,
  REFUSALS_STAGE,
  withEditorReturn,
} from '../../../src/view/editor-address.js';

const paramsOf = (search: string): URLSearchParams => new URLSearchParams(search.slice(1));

describe('addressedStage', () => {
  it('opens the stage the address names, the opening stage for none or one the editor lacks', () => {
    for (const stage of STAGES) expect(addressedStage(paramsOf(editorEntry('walhalla', stage)))).toBe(stage);
    expect(addressedStage(paramsOf(editorEntry('walhalla')))).toBe(OPENING_STAGE);
    expect(addressedStage(paramsOf(editorEntry('walhalla', 'constructor')))).toBe(OPENING_STAGE);
  });

  it("opens a draft on the stage the game's side names for its reasons", () => {
    expect(addressedStage(paramsOf(editorEntry('walhalla', REFUSALS_STAGE)))).toBe('check');
  });
});

describe('withStage', () => {
  it('names the open stage and keeps the rest of the address', () => {
    const url = withStage('http://127.0.0.1:5194/?lang=pol&editor=walhalla&stage=terrain', 'rules');
    expect(url.search).toBe('?lang=pol&editor=walhalla&stage=rules');
  });
});

describe('the question about the match start', () => {
  it("is asked by a library card's address and is gone from the address once asked", () => {
    const search = openingSearch('dolina', true, new URLSearchParams('lang=pol'));
    expect(asksToPlay(paramsOf(search))).toBe(true);
    expect(asksToPlay(paramsOf(openingSearch('dolina', false, new URLSearchParams())))).toBe(false);
    const asked = withoutAsking(`http://127.0.0.1:5194/${search}&fix=seat-0&returned=`);
    expect(asked.search).toBe('?lang=pol&editor=dolina');
  });
});

describe('the way back to a stage', () => {
  it("carries every stage of the editor through a match's address", () => {
    for (const stage of STAGES) {
      const carried = withEditorReturn(new URLSearchParams('map=walhalla'), { mapId: 'walhalla', stage });
      expect(editorReturnOf(carried)).toEqual({ mapId: 'walhalla', stage });
    }
  });
});

describe('the way back from a match', () => {
  it('opens the editor once told it came back, which a reload is not', () => {
    const entry = editorReturnEntry({ mapId: 'dolina', stage: 'rules' });
    expect(cameBack(paramsOf(entry))).toBe(true);
    expect(addressedStage(paramsOf(entry))).toBe('rules');
    expect(cameBack(withoutAsking(`http://127.0.0.1:5194/${entry}`).searchParams)).toBe(false);
  });
});
