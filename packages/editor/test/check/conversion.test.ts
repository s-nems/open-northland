import type { MapDocuments } from '@open-northland/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import { describe, expect, it } from 'vitest';
import { conversionCheck, conversionNotes } from '../../src/check/conversion.js';
import { buildProblemReport } from '../../src/check/report.js';
import { openMapModel } from '../../src/model/index.js';
import { openedFixture } from '../fixtures/map.js';

/** A lift that met every kind of reason the notes count, and some they pass over. */
const EVERY_LOSS: ScriptLiftReport = {
  sourceUnits: 9,
  untypedLines: { unknownOpcode: 2, playerNotASeat: 1 },
  resolvedLines: [
    { rule: 4, list: 'actions', tokens: ['Disable All'], reason: 'unknownOpcode', became: 'dropped' },
  ],
  lost: { nameWithoutRecord: 2, allowRow: 1 },
  dropped: {
    unitOffMap: 2,
    buildingOnTakenNode: 1,
    linkToNothing: 4,
    banOfNothing: 1,
    repeatedRow: 7,
    undecodedLine: 40,
    pairOfOneSeat: 1,
  },
  changed: { ruleNeverHolds: 2, tokenCount: 5, keptGroups: 1, filmlessEnd: 1 },
};

/** The rows the conversion's check gives a model of the fixture. */
const rowsOf = (notes: ReturnType<typeof conversionNotes>) =>
  buildProblemReport(conversionCheck(notes).run(openMapModel(openedFixture().map)), []);

/** The fixture's documents with `edit` applied to its main map. */
function fixture(edit: (main: MapDocuments['main']) => Partial<MapDocuments['main']> = () => ({})) {
  const { map } = openedFixture();
  return { ...map, main: { ...map.main, ...edit(map.main) } };
}

describe('the notes of a converted map', () => {
  it('count each kind of loss once, in its row of the problem model', () => {
    const map = fixture((main) => ({
      texts: { ...main.texts, texts: { ...main.texts.texts, t2: {}, t3: {} } },
      briefing: {
        ...main.briefing,
        pages: [...main.briefing.pages, { id: 'pg2', label: 'Strona 2', converted: {} }],
      },
    }));
    const notes = conversionNotes(EVERY_LOSS, map);
    // Each line the report names goes on to the dialog that lists them.
    expect(notes.resolved).toEqual(EVERY_LOSS.resolvedLines);
    expect(notes.lost).toEqual([
      { kind: 'resolvedLines', count: 3 },
      { kind: 'lostRows', count: 3 },
      { kind: 'unreadSeatRows', count: 1 },
      { kind: 'skippedUnits', count: 3 },
      { kind: 'droppedDetails', count: 4 },
      { kind: 'missingTexts', count: 2 },
      { kind: 'missingPages', count: 1 },
    ]);
    // The fixture's terrain has a painted road.
    expect(notes.changed).toEqual([
      { kind: 'roads' },
      { kind: 'neverHolds', count: 2 },
      { kind: 'keptGroups', count: 1 },
      { kind: 'filmlessEnd', count: 1 },
    ]);
    const rows = rowsOf(notes);
    expect(rows.map((row) => [row.section, row.check, row.message])).toEqual([
      ['warning', 'rules.convertedLines', { key: 'check.conversion.resolvedLines', params: { count: 3 } }],
      ['warning', 'rules.convertedLost', { key: 'check.conversion.lostRows', params: { count: 3 } }],
      [
        'warning',
        'players.convertedUnread',
        { key: 'check.conversion.unreadSeatRows', params: { count: 1 } },
      ],
      ['warning', 'objects.convertedSkipped', { key: 'check.conversion.skippedUnits', params: { count: 3 } }],
      [
        'warning',
        'objects.convertedDetails',
        { key: 'check.conversion.droppedDetails', params: { count: 4 } },
      ],
      [
        'warning',
        'texts.convertedMissingTexts',
        { key: 'check.conversion.missingTexts', params: { count: 2 } },
      ],
      [
        'warning',
        'texts.convertedMissingPages',
        { key: 'check.conversion.missingPages', params: { count: 1 } },
      ],
    ]);
    expect(rows.every((row) => !row.blocksPlay)).toBe(true);
  });
});
