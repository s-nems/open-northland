import type { MapModel } from '../../model/index.js';
import { mapTexts } from '../../texts/map-texts.js';
import type { Check, Finding } from '../checker.js';
import { finding, MAP_SUBJECT } from './finding.js';

/** The description the game's map list shows, a step before the first game while the map has none. */
export const description: Check<MapModel> = {
  ids: ['texts.writeDescription'],
  run: (model) =>
    model.meta.description === undefined
      ? [
          finding(
            model,
            'texts.writeDescription',
            MAP_SUBJECT,
            { key: 'texts.writeDescription' },
            { kind: 'description' },
          ),
        ]
      : [],
};

/**
 * The translations each language the map has texts in misses, against the required language
 * (`mapTexts`, the number the Texts stage's language chip shows): one row per language.
 */
export function missingTranslations(model: MapModel): Check<MapModel> {
  const texts = mapTexts(model);
  return {
    ids: ['texts.missingTranslations'],
    run(map) {
      const required = map.meta.language;
      const findings: Finding[] = [];
      for (const language of texts.languages()) {
        const count = language === required ? 0 : texts.missingCount(language);
        if (count === 0) continue;
        const message = { key: 'texts.missingTranslations', params: { count, language, fallback: required } };
        findings.push(
          finding(map, 'texts.missingTranslations', MAP_SUBJECT, message, { kind: 'missingTexts', language }),
        );
      }
      return findings;
    },
  };
}
