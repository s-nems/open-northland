import { ScriptDocument } from '@open-northland/data/map-format';
import { scriptIndex } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import type { ContentNames } from '../../../../../src/entries/editor/stages/rules/content-names.js';
import { mapNames } from '../../../../../src/entries/editor/stages/rules/names.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const CONTENT: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};

/** The fixture's rules script, seat 2 named by the text `t1` („Witaj”, Polish only). */
async function namesOf(language: 'pol' | 'eng') {
  const base = rulesScript();
  const seats = base.seats.map((seat) => (seat.seat === 2 ? { ...seat, name: 't1' as const } : seat));
  const { model } = openWithScript(ScriptDocument.parse({ ...base, seats }));
  const words = await loadEditorMessages('pol');
  return {
    names: mapNames(model.main, () => model.meta, scriptIndex(model.main), CONTENT, language, words),
    model,
  };
}

describe("the map's names in a rule's sentence", () => {
  it('names a seat by its authored text, else by its lobby colour, a missing one as missing', async () => {
    const { names } = await namesOf('pol');
    expect(names.seatName(2)).toBe('Witaj');
    expect(names.seatName(1)).toBe('czerwony');
    expect(names.seatName(7)).toBe('nie ma na mapie');
    // In running text a seat always carries its number, so two seats of one colour stay apart.
    expect([names.seatText(2), names.seatText(1), names.seatText(7)]).toEqual([
      'gracz 2 (Witaj)',
      'gracz 1 (czerwony)',
      'gracz 7 (nie ma na mapie)',
    ]);
    // After a preposition, as „Desanty na gracza 7” reads it.
    expect(names.seatText(7, 'oblique')).toBe('gracza 7 (nie ma na mapie)');
    expect(names.seatTribe(2)).toBe('frank');
  });

  it('tells two sub-maps of one title apart by their place in the list, a single title as it is', async () => {
    const { names, model } = await namesOf('pol');
    const titled = (id: 's1' | 's2' | 's3', pol: string) => ({ id, title: { pol } });
    model.setMeta(
      { ...model.meta, subMaps: [titled('s1', 'Jaskinia'), titled('s2', 'Jaskinia'), titled('s3', 'Wieża')] },
      ['texts'],
    );
    expect(['s1', 's2', 's3', 's4'].map((id) => names.subMap(id))).toEqual([
      'Jaskinia (mapa podrzędna 1)',
      'Jaskinia (mapa podrzędna 2)',
      'Wieża',
      undefined,
    ]);
  });

  it('numbers a rule as the author sees it, from 1, and reads a text in a language that has it', async () => {
    const { names } = await namesOf('eng');
    expect(names.rule('r1')).toEqual({ label: 'Odprawa', number: 1 });
    expect(names.rule('r4')).toEqual({ label: undefined, number: 4 });
    // „Witaj” is written in Polish only, which an English reader falls back to.
    expect(names.text('t1')).toBe('Witaj');
    expect(names.subMap('s1')).toBe('Jaskinia');
    expect(names.place('p1')?.label).toBe('Plaża');
    expect(names.signal('sg1')).toEqual({ label: 'Atak', number: 3 });
  });
});
