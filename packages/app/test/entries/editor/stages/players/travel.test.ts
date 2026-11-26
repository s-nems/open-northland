import type { ScriptDocument } from '@open-northland/data/map-format';
import { teamsOf } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { playersScript, seatRow } from '../../../../../../editor/test/fixtures/players.js';
import { travelTarget } from '../../../../../src/entries/editor/stages/players/travel.js';

const { meta } = openedFixture().map;
const strings = { header: { document: 'strings', format: 1, map: meta.header.map }, texts: {} } as const;
const view = (
  script: ScriptDocument,
  texts: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
) => ({
  meta,
  script,
  strings: { ...strings, texts },
  kind: meta.kind,
  teams: teamsOf(script),
});
const friends = (a: number, b: number) => [
  { from: a, to: b, stance: 'friend' },
  { from: b, to: a, stance: 'friend' },
];
const seats = [seatRow(0, 'blue', { name: 't1' }), seatRow(1, 'red'), seatRow(2, 'yellow')];
const before = playersScript({ seats });

describe('travelTarget', () => {
  it("a seat's change lands on the row control or detail block that shows it", () => {
    const changed = (fields: Readonly<Record<string, unknown>>) =>
      travelTarget(view(before), view(playersScript({ seats, ...fields })));
    expect(changed({ seats: [seats[0], seatRow(1, 'green'), seats[2]] })).toEqual({
      tab: 'roster',
      seat: 1,
      row: 'colour',
    });
    expect(changed({ seats: [seats[0], seats[1], seatRow(2, 'yellow', { type: 'none' })] })).toEqual({
      tab: 'roster',
      seat: 2,
      row: 'control',
    });
    expect(changed({ start: { papers: [{ seat: 2, kind: 2 }], permissions: [], weather: [] } })).toEqual({
      tab: 'roster',
      seat: 2,
      key: 'papers.add',
    });
    expect(changed({ seats: seats.slice(0, 2) })).toEqual({ tab: 'roster', add: true });
    expect(travelTarget(view(before), view(before, { t1: { pol: 'Osada' } }))).toEqual({
      tab: 'roster',
      seat: 0,
      row: 'name',
    });
  });

  it("a pair's change lands on the team select where the teams changed, else on the pair's cell", () => {
    const teamed = playersScript({ seats, relations: friends(0, 2) });
    expect(travelTarget(view(before), view(teamed))).toEqual({ tab: 'teams', team: 0 });
    const stance = playersScript({ seats, relations: [{ from: 2, to: 1, stance: 'neutral' }] });
    expect(travelTarget(view(before), view(stance))).toEqual({ tab: 'teams', from: 2, to: 1 });
  });
});
