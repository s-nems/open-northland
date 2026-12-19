import type { Finding, ProblemRow } from '@open-northland/editor/check';
import { openMapModel } from '@open-northland/editor/model';
import { setActiveLocale } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../editor/test/fixtures/players.js';
import { editorSeats, rowScope, rowSentence } from '../../src/check/sentence.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

const SEATS = { number: (seat: number) => seat, name: () => undefined, editor: false } as const;

/** The row of the fields named `field` left empty in `rules`, one finding a field. */
function emptyFieldRow(field: string, rules: readonly `r${number}`[]): ProblemRow {
  const message = { key: 'check.problems.blocks.emptyField', params: { field } };
  const empty = (rule: `r${number}`): Finding => ({
    check: 'references.emptyField',
    subject: { subMap: null, thing: { kind: 'id', id: rule } },
    message,
    fix: null,
    stage: 'rules',
  });
  return {
    section: 'blocks',
    check: 'references.emptyField',
    stage: 'rules',
    message,
    findings: rules.map(empty),
    blocksPlay: true,
  };
}

it('names the kind of an emptied field, and counts the fields and the rules that hold them apart', async () => {
  setActiveLocale('pol');
  const words = await loadEditorMessages('pol');
  const row = emptyFieldRow('seat', ['r1', 'r1', 'r1', 'r2', 'r2']);
  expect(rowSentence(words, row, SEATS)).toBe(
    'W regułach jest 5 pustych pól „gracz” (reguł z takimi polami: 2). Gra nie wczyta mapy, dopóki ich nie uzupełnisz.',
  );
});

it("names a march's empty place by where it goes, apart from a player who receives", async () => {
  setActiveLocale('pol');
  const words = await loadEditorMessages('pol');
  const named = (field: string) => rowSentence(words, emptyFieldRow(field, ['r1']), SEATS);
  expect(named('destination')).toContain('„dokąd”');
  expect(named('to')).toContain('„odbiorca”');
});

it("names a sub-map's player by that sub-map's seat, not the main map's of the same number", async () => {
  setActiveLocale('pol');
  const words = await loadEditorMessages('pol');
  const { map } = openedFixture();
  const cave = map.subMaps.get(SUB_MAP);
  if (cave === undefined) throw new Error('the fixture has a sub-map');
  const model = openMapModel({
    ...map,
    main: { ...map.main, script: playersScript({ seats: [seatRow(1, 'red')] }) },
    subMaps: new Map([[SUB_MAP, { ...cave, script: playersScript({ seats: [seatRow(1, 'green')] }) }]]),
  });
  const message = { key: 'check.problems.players.foreignBuildings', params: { seat: 1, buildings: 2 } };
  const row: ProblemRow = {
    section: 'warning',
    check: 'players.foreignBuildings',
    stage: 'players',
    message,
    findings: [
      {
        check: 'players.foreignBuildings',
        subject: { subMap: SUB_MAP, thing: { kind: 'seat', seat: 1 } },
        message,
        fix: null,
      },
    ],
    blocksPlay: false,
  };
  expect(rowSentence(words, row, editorSeats(model, rowScope(row)))).toMatch(
    /^Gracz 1 \(zielony\) ma budynki/,
  );
});
