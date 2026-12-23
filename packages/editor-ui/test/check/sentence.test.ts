import type { ProblemRow } from '@open-northland/editor/check';
import { openMapModel } from '@open-northland/editor/model';
import { setActiveLocale } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../editor/test/fixtures/players.js';
import { editorSeats, rowScope, rowSentence } from '../../src/check/sentence.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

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
