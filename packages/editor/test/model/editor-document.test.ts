import { MAX_EDITOR_DOCUMENT_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  defaultEditorDocument,
  EDITOR_FORMAT,
  type EditorDocument,
  readEditorDocument,
  writeEditorDocument,
} from '../../src/model/index.js';
import { editorDocument, MAP_ID } from '../fixtures/map.js';
import { playersScript } from '../fixtures/players.js';

const OTHER_MAP = 'kraina_lodu';
const LOBBY = { offers: [] };

/** A skirmish script whose victory table is `victory` and whose one rule ends with `verdict`, if any. */
const skirmish = (victory: readonly object[], verdict?: string) =>
  playersScript({
    lobby: LOBBY,
    victory,
    folders: [
      {
        id: 'f1',
        rules: [
          {
            id: 'r1',
            active: true,
            require: 'all',
            conditions: [{ kind: 'timePassed', seconds: 60 }],
            actions: verdict === undefined ? [] : [{ kind: verdict, seat: 0 }],
          },
        ],
      },
    ],
  });
const endingOf = (victory: readonly object[], verdict?: string) =>
  defaultEditorDocument(MAP_ID, skirmish(victory, verdict)).ending.choice;

describe('the editor document', () => {
  it('reads back what it wrote, marks and the ending folder included', () => {
    const document: EditorDocument = {
      ...editorDocument(),
      ending: { choice: 'goods', folder: 'f2' },
      intended: [{ check: 'rules.unusedPlace', subMap: 's1', target: { kind: 'id', id: 'p1' } }],
    };
    expect(readEditorDocument(writeEditorDocument(document), MAP_ID)).toEqual({ kind: 'read', document });
  });

  it('drops a newer version as newer, and a damaged one, another map`s or an oversize one as unreadable', () => {
    const text = writeEditorDocument(editorDocument());
    const newer = JSON.stringify({ editorFormat: EDITOR_FORMAT + 1, seasons: ['winter'] });
    expect(readEditorDocument(newer, MAP_ID)).toEqual({ kind: 'dropped', reason: 'newer' });
    const unreadable = { kind: 'dropped', reason: 'unreadable' };
    for (const damaged of [text.slice(1), '[]', JSON.stringify({ ...editorDocument(), kind: 'campaign' })])
      expect(readEditorDocument(damaged, MAP_ID), damaged).toEqual(unreadable);
    expect(readEditorDocument(text, OTHER_MAP)).toEqual(unreadable);
    const padded = text.padEnd(MAX_EDITOR_DOCUMENT_BYTES + 1, ' ');
    expect(readEditorDocument(padded, MAP_ID)).toEqual(unreadable);
  });

  it('makes a map without a lobby a scenario ending on its own rules', () => {
    expect(defaultEditorDocument(MAP_ID, playersScript())).toEqual({
      editorFormat: EDITOR_FORMAT,
      map: MAP_ID,
      kind: 'scenario',
      ending: { choice: 'ownRules' },
      intended: [],
    });
  });

  it('reads a skirmish`s ending off its first victory row, or the last one standing where no rule decides', () => {
    expect(defaultEditorDocument(MAP_ID, skirmish([])).kind).toBe('skirmish');
    expect(endingOf([{ kind: 'goods', goods: [] }])).toBe('goods');
    expect(endingOf([{ kind: 'inhabitants', count: 50, soldiers: true }])).toBe('soldiers');
    expect(endingOf([{ kind: 'inhabitants', count: 50 }])).toBe('inhabitants');
    expect(endingOf([])).toBe('eliminate');
    expect(endingOf([{ kind: 'wonByRule' }])).toBe('eliminate');
    // A rule that declares a player won or lost takes the game's last-one-standing rule away.
    expect(endingOf([], 'winMatch')).toBe('ownRules');
    expect(endingOf([], 'loseMatch')).toBe('ownRules');
    expect(endingOf([{ kind: 'wonByRule' }, { kind: 'goods', goods: [] }])).toBe('ownRules');
  });
});
