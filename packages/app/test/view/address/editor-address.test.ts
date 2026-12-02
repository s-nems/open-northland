import { STAGES } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import {
  asksToFix,
  draftEntry,
  EDITOR_RETURN_PARAM,
  editorEntry,
  editorReturnEntry,
  editorReturnOf,
  REFUSALS_STAGE,
  withEditorReturn,
  withoutEditorReturn,
} from '../../../src/view/address/editor-address.js';

const returnOf = (value: string) => editorReturnOf(new URLSearchParams({ [EDITOR_RETURN_PARAM]: value }));

describe('editorEntry', () => {
  it('opens the first screen, a map, or a map on a stage', () => {
    expect(editorEntry()).toBe('?editor');
    expect(editorEntry('walhalla')).toBe('?editor=walhalla');
    expect(editorEntry('walhalla', REFUSALS_STAGE)).toBe('?editor=walhalla&stage=check');
  });
});

describe('the way back to the editor', () => {
  it('leads to the editor on the map and the stage it names', () => {
    const back = returnOf('4f0c2a9e-77a1-4c11-9d0e-3b1f6a2c8d10:rules');
    expect(back).toEqual({ mapId: '4f0c2a9e-77a1-4c11-9d0e-3b1f6a2c8d10', stage: 'rules', subMap: null });
    expect(back === null ? null : editorReturnEntry(back)).toBe(
      '?editor=4f0c2a9e-77a1-4c11-9d0e-3b1f6a2c8d10&stage=rules&returned=',
    );
  });

  it('is none for a page that carries none, or one that names no valid map or stage', () => {
    expect(editorReturnOf(new URLSearchParams('map=walhalla'))).toBeNull();
    for (const forged of [
      '',
      'walhalla',
      'walhalla:',
      ':rules',
      'walhalla:rules:check',
      '../walhalla:rules',
      'https://example.com:rules',
      '//example.com/x:rules',
      'walhalla:Rules',
      'walhalla:rules/../x',
      `${'a'.repeat(129)}:rules`,
      'dolina:rules:s01',
      'dolina:rules:x1',
      'dolina:rules:s1:s2',
      'dolina:rules:',
    ])
      expect(returnOf(forged), forged).toBeNull();
    expect(returnOf('dolina:rules')).toEqual({ mapId: 'dolina', stage: 'rules', subMap: null });
    // The format numbers sub-maps from 0 as it does every id.
    expect(returnOf('dolina:rules:s0')).toEqual({ mapId: 'dolina', stage: 'rules', subMap: 's0' });
  });

  it('opens nothing but the editor on this page, whatever the value', () => {
    const back = returnOf('walhalla:check');
    if (back === null) throw new Error('a valid way back reads as none');
    const entry = editorReturnEntry(back);
    expect(entry.startsWith('?')).toBe(true);
    expect(new URL(entry, 'http://127.0.0.1:5194/').origin).toBe('http://127.0.0.1:5194');
    expect([...new URLSearchParams(entry.slice(1)).keys()]).toEqual(['editor', 'stage', 'returned']);
  });

  it('is set on a search and taken off it, the rest of the search kept', () => {
    const search = new URLSearchParams('map=walhalla&seed=7');
    const back = { mapId: 'walhalla', stage: 'players', subMap: null };
    const carried = withEditorReturn(search, back);
    expect(editorReturnOf(carried)).toEqual(back);
    expect(withoutEditorReturn(carried).toString()).toBe('map=walhalla&seed=7');
    expect(search.toString()).toBe('map=walhalla&seed=7');
    // Every stage of the editor and the sub-map shown come back through a match's address.
    for (const stage of STAGES) {
      for (const subMap of [null, 's3']) {
        const each = { mapId: 'walhalla', stage, subMap };
        expect(editorReturnOf(withEditorReturn(new URLSearchParams('map=walhalla'), each))).toEqual(each);
      }
    }
  });
});

describe('a draft opened from the game', () => {
  it('opens on Sprawdzenie and asks the editor for the fix of its first reason', () => {
    const entry = draftEntry('szkic');
    expect(Object.fromEntries(new URLSearchParams(entry))).toEqual({
      editor: 'szkic',
      stage: 'check',
      fix: '',
    });
    expect(asksToFix(new URLSearchParams(entry))).toBe(true);
    expect(asksToFix(new URLSearchParams(editorEntry('szkic')))).toBe(false);
  });
});
