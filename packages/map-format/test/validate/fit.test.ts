import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MAX_PAGE_PARAGRAPHS } from '../../src/lower/page.js';
import {
  briefing,
  draft,
  meta,
  multiplayerMeta,
  PERSON,
  refusalsOf,
  rule,
  SEAT,
  script,
  scriptWithRules,
  subMap,
  textsDocument,
  warningsOf,
} from './fixture.js';

/** The fixture map is 2 x 2 cells, so its lattice ends at node 3. */
const EDGE = 3;
const PAST = 4;

describe('fit stage', () => {
  it('takes a lobby table only on the main script of a map listed for multiplayer', () => {
    const lobby = { offers: [] };
    expect(refusalsOf(draft({ script: script({ lobby }), meta: multiplayerMeta() }))).toEqual([]);
    expect(refusalsOf(draft({ script: script({ lobby }) }))).toEqual([
      'fit.lobbyOffMultiplayer @ script lobby',
    ]);
    const listed = meta({
      listing: { types: ['userMultiplayer'] },
      subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }],
    });
    const cave = { s1: subMap('s1', { script: script({ lobby }, 's1') }) };
    expect(refusalsOf(draft({ meta: listed, subMaps: cave }))).toEqual([
      'fit.lobbyOffMultiplayer @ s1/script lobby',
    ]);
  });

  it('refuses a weapon on a line that permits, discovers or asks of a profession, and only there', () => {
    const armed = { profession: 'soldier', weapon: 'sword_short' };
    const allow = rule('r0', [], [{ kind: 'allowProfession', seat: 0, figure: armed }]);
    expect(refusalsOf(draft({ script: scriptWithRules([allow]) }))).toEqual([
      'fit.armedProfessionLine @ script folders.0.rules.0.actions.0.figure.weapon',
    ]);
    const spawn = rule(
      'r0',
      [],
      [{ kind: 'spawnPeople', seat: 0, figure: armed, count: 1, point: 'p1', into: 'none' }],
    );
    expect(refusalsOf(draft({ script: scriptWithRules([spawn]) }))).not.toContain(
      'fit.armedProfessionLine @ script folders.0.rules.0.actions.0.figure.weapon',
    );
  });

  it('keeps every unit on the lattice of its own terrain', () => {
    const units = [
      { ...PERSON, hx: EDGE, hy: EDGE },
      { ...PERSON, id: 'u2', hx: PAST },
      { ...PERSON, id: 'u3', hy: PAST },
    ];
    expect(refusalsOf(draft({ script: script({ units }) }))).toEqual([
      'fit.offMap @ script units.1',
      'fit.offMap @ script units.2',
    ]);
  });

  it("refuses an editor page's text with more paragraphs than the book sets, in any language", () => {
    const paragraphs = (count: number) => 'a\n\n'.repeat(count);
    const page = { id: 'pg1', label: 'Wstęp', layout: [{ kind: 'body', text: 't1' }] };
    const texts = { t1: { pol: paragraphs(MAX_PAGE_PARAGRAPHS), eng: paragraphs(MAX_PAGE_PARAGRAPHS + 1) } };
    expect(refusalsOf(draft({ texts: textsDocument(texts), briefing: briefing([page]) }))).toEqual([
      'fit.pageTextTooLong @ texts texts.t1.eng',
    ]);
  });

  it('only warns of a place outside the map', () => {
    const places = [
      { id: 'p1', kind: 'point', hx: PAST, hy: 0 },
      { id: 'a1', kind: 'area', hx: EDGE, hy: EDGE, range: 40 },
    ];
    const far = draft({ script: script({ places, seats: [SEAT] }) });
    expect(refusalsOf(far)).toEqual([]);
    expect(warningsOf(far)).toEqual(['script.placeOffMap @ script places.0']);
  });
  it('refuses more tributes, one for every seat of each a seat has one of, than the game has slots', () => {
    const seats = [SEAT, { ...SEAT, seat: 1, control: 'computer', color: 'red' }];
    const tributes = (plain: number) => [
      { id: 'tr0', perSeat: true },
      ...Array.from({ length: plain }, (_, slot) => ({ id: `tr${slot + 1}` })),
    ];
    const forEach = [rule('r1', [], [], { seats: [0, 1] })];
    const refused = (plain: number) =>
      refusalsOf(draft({ script: scriptWithRules(forEach, { seats, tributes: tributes(plain) }) }));
    expect(refused(MISSION_TRIBUTE_SLOTS - seats.length)).toEqual([]);
    expect(refused(MISSION_TRIBUTE_SLOTS - seats.length + 1)).toEqual([
      'fit.tooManyTributes @ script tributes',
    ]);
  });
});
