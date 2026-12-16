import type { AssetId } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { filmsInRoom } from '../../../src/check/catalogue/texts.js';
import { createProblemChecker } from '../../../src/check/checker.js';
import { subjectKey } from '../../../src/check/subject.js';
import { mapTexts } from '../../../src/texts/map-texts.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { checked, mapOf } from '../../support/check-findings.js';

const script = playersScript({
  seats: [seatRow(0, 'blue', { control: 'human' })],
  units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier' }],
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

  it('names each film a room leaves behind on a map played in rooms, folded under one count', () => {
    const model = mapOf(script);
    const films = ['1111111111111111', '2222222222222222'] as AssetId[];
    const poster = '3333333333333333' as AssetId;
    model.setMeta(
      {
        ...model.meta,
        assets: [
          ...films.map((id) => ({ id, type: 'video/webm' as const, bytes: 9, poster })),
          { id: poster, type: 'image/png', bytes: 9, width: 8, height: 8 },
        ],
      },
      ['assets'],
    );
    let behind: readonly AssetId[] | null = null;
    const found = () =>
      createProblemChecker([filmsInRoom(() => behind)])
        .refresh(model)
        .map((finding) => ({ subject: subjectKey(finding.subject), params: finding.message.params }));
    behind = films;
    // A map no room plays leaves nothing behind.
    expect(found()).toEqual([]);
    model.setMeta({ ...model.meta, listing: { ...model.meta.listing, types: ['userMultiplayer'] } }, [
      'texts',
    ]);
    // Unmeasured, the check cannot tell, so a save keeps its marks.
    behind = null;
    expect(found()).toEqual([]);
    expect(filmsInRoom(() => behind).known?.(model)).toBe(false);
    behind = [films[1] as AssetId, '4444444444444444' as AssetId];
    // A film gone from the map since the measure is not named.
    expect(found()).toEqual([{ subject: `/${films[1]}`, params: { count: 1 } }]);
    expect(filmsInRoom(() => behind).known?.(model)).toBe(true);
  });
});
