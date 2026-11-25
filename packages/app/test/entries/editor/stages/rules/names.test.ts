import { ScriptDocument } from '@open-northland/data/map-format';
import { scriptIndex } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import type { ContentNames } from '../../../../../src/entries/editor/stages/rules/content-names.js';
import { mapNames } from '../../../../../src/entries/editor/stages/rules/names.js';

const CONTENT: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};

/** The fixture's rules script, seat 2 named by the text `t1` („Witaj”, Polish only). */
function namesOf(language: 'pol' | 'eng') {
  const base = rulesScript();
  const seats = base.seats.map((seat) => (seat.seat === 2 ? { ...seat, name: 't1' as const } : seat));
  const { model } = openWithScript(ScriptDocument.parse({ ...base, seats }));
  return mapNames(model.main, () => model.meta, scriptIndex(model.main), CONTENT, language);
}

describe("the map's names in a rule's sentence", () => {
  it('names a seat by its authored text, else by its lobby colour as running text writes it', () => {
    const names = namesOf('pol');
    expect(names.seatName(2)).toBe('Witaj');
    expect(names.seatName(1)).toBe('czerwony');
    expect(names.seatName(7)).toBeUndefined();
    expect(names.seatTribe(2)).toBe('frank');
  });

  it('numbers a rule as the author sees it, from 1, and reads a text in a language that has it', () => {
    const names = namesOf('eng');
    expect(names.rule('r1')).toEqual({ label: 'Odprawa', number: 1 });
    expect(names.rule('r4')).toEqual({ label: undefined, number: 4 });
    // „Witaj” is written in Polish only, which an English reader falls back to.
    expect(names.text('t1')).toBe('Witaj');
    expect(names.subMap('s1')).toBe('Jaskinia');
    expect(names.place('p1')?.label).toBe('Plaża');
    expect(names.signal('sg1')).toEqual({ label: 'Atak', number: 3 });
  });
});
