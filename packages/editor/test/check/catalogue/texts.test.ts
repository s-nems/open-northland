import { describe, expect, it } from 'vitest';
import { mapTexts } from '../../../src/texts/map-texts.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { checked, mapOf } from '../../support/check-findings.js';

const script = playersScript({
  seats: [seatRow(0, 'blue', { control: 'human' })],
  units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier' }],
});

describe('the text checks', () => {
  it('asks for a description while the map has none', () => {
    const model = mapOf(script);
    expect(checked(model, 'texts.writeDescription').map((row) => row.to)).toEqual([{ kind: 'description' }]);
    model.setMeta({ ...model.meta, description: { pol: 'Dolina rzeki.' } }, ['texts']);
    expect(checked(model, 'texts.writeDescription')).toEqual([]);
  });

  it('counts the texts each language misses against the required one, one row a language', () => {
    const model = mapOf(script);
    model.setDocument(
      null,
      'texts',
      {
        ...model.main.texts,
        texts: { t1: { pol: 'Witaj', eng: 'Hello' }, t2: { pol: 'Żegnaj' }, t3: { pol: 'Las', ger: 'Wald' } },
      },
      ['texts'],
    );
    const missing = (language: 'eng' | 'ger') => mapTexts(model).missingCount(language);
    expect(checked(model, 'texts.missingTranslations')).toEqual([
      {
        check: 'texts.missingTranslations',
        subject: '/map',
        message: 'texts.missingTranslations',
        params: { count: missing('eng'), language: 'eng', fallback: 'pol' },
        to: { kind: 'missingTexts', language: 'eng' },
      },
      {
        check: 'texts.missingTranslations',
        subject: '/map',
        message: 'texts.missingTranslations',
        params: { count: missing('ger'), language: 'ger', fallback: 'pol' },
        to: { kind: 'missingTexts', language: 'ger' },
      },
    ]);
  });
});
