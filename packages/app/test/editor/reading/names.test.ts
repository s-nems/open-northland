import { scriptIndex } from '@open-northland/editor/rules';
import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openWithScript, rulesScript } from '../../../../editor/test/fixtures/rules.js';
import type { ContentNames } from '../../../src/editor/reading/content-names.js';
import { mapNames } from '../../../src/editor/reading/names.js';
import { shownMapText } from '../../../src/editor/shell/map-text.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { STORED_NAMES } from '../support/rules-stage.js';

const CONTENT: ContentNames = STORED_NAMES;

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

  it("shows a seat's hostile authored name safely: a direction override as a mark, a long one capped", async () => {
    const { names, model } = await namesOf('pol');
    const RIGHT_TO_LEFT_OVERRIDE = '‮';
    const hostile = `${RIGHT_TO_LEFT_OVERRIDE}Witaj${'x'.repeat(5000)}`;
    model.setDocument(null, 'texts', { ...model.main.texts, texts: { t1: { pol: hostile } } }, ['texts']);
    const shown = names.seatName(2) ?? '';
    expect(shown.startsWith('�Witaj')).toBe(true);
    expect(shown.length).toBeLessThan(hostile.length);
    expect(shown).toBe(shownMapText(hostile));
    expect(names.seatText(2)).toBe(`gracz 2 (${shown})`);
  });

  it("shows the script's hostile labels safely, a text keeping its line breaks", async () => {
    const OVERRIDE = '‮';
    const script = rulesScript();
    const hostile = ScriptDocument.parse({
      ...script,
      places: script.places.map((place) => ({ ...place, label: `${OVERRIDE}${place.id}` })),
      groups: script.groups.map((group) => ({ ...group, label: `${OVERRIDE}${group.id}` })),
      signals: script.signals.map((signal) => ({ ...signal, label: `${OVERRIDE}${signal.id}` })),
    });
    const { model } = openWithScript(hostile);
    const words = await loadEditorMessages('pol');
    const names = mapNames(model.main, () => model.meta, scriptIndex(model.main), CONTENT, 'pol', words);
    model.setDocument(null, 'texts', { ...model.main.texts, texts: { t1: { pol: `Witaj\n${OVERRIDE}` } } }, [
      'texts',
    ]);
    expect([names.place('p1')?.label, names.group('gp200')?.label, names.signal('sg1')?.label]).toEqual([
      '�p1',
      '�gp200',
      '�sg1',
    ]);
    expect(names.text('t1')).toBe('Witaj\n�');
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
    expect(names.signal('sg1')).toEqual({ label: 'Atak', number: 1 });
  });

  it('names a recording by its authored label (shown safely), else by its number among the map’s files', async () => {
    const { names, model } = await namesOf('pol');
    model.setMeta(
      {
        ...model.meta,
        assets: [
          { id: '1111111111111111', type: 'audio/ogg', bytes: 100, label: 'Muzyka bitwy' },
          { id: '2222222222222222', type: 'audio/ogg', bytes: 100 },
          { id: '3333333333333333', type: 'audio/ogg', bytes: 100, label: '‮Fanfara' },
        ],
      },
      ['assets'],
    );
    expect([
      names.recording('1111111111111111'),
      names.recording('2222222222222222'),
      names.recording('3333333333333333'),
      names.recording('9999999999999999'),
    ]).toEqual(['Muzyka bitwy', 'nagranie nr 2', '\uFFFDFanfara', undefined]);
  });
});
