import { describe, expect, it } from 'vitest';
import { MAX_PAGE_PARAGRAPHS } from '../../../src/map-format/lower/page.js';
import { briefing, draft, PERSON, refusalsOf, SEAT, script, textsDocument, warningsOf } from './fixture.js';

/** The fixture map is 2 x 2 cells, so its lattice ends at node 3. */
const EDGE = 3;
const PAST = 4;

describe('fit stage', () => {
  it('keeps every unit on the lattice of its own terrain', () => {
    const units = [
      { ...PERSON, hx: EDGE, hy: EDGE },
      { ...PERSON, id: 'u2', hx: PAST },
      { ...PERSON, id: 'u3', hy: -1 },
    ];
    expect(refusalsOf(draft({ script: script({ units }) }))).toEqual([
      'fit.offMap @ script units.1',
      'fit.offMap @ script units.2',
    ]);
  });

  it("keeps the modules' seats among the script's", () => {
    const gearSchedule = { seats: [5], steps: [{ atSeconds: 60, grants: [{ goods: ['wood'] }] }] };
    const modules = { gearSchedule, deathDrops: { withheldSeats: [0, 6] } };
    expect(refusalsOf(draft({ script: script({ modules }) }))).toEqual([
      'fit.unlistedModuleSeat @ script modules.gearSchedule.seats.0',
      'fit.unlistedModuleSeat @ script modules.deathDrops.withheldSeats.1',
    ]);
  });

  it("refuses an editor page's text with more paragraphs than the book sets, in any language", () => {
    const paragraphs = (count: number) => 'akapit\n\n'.repeat(count);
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
});
