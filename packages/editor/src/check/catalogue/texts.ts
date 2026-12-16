import type { AssetId } from '@open-northland/data';
import { assetKindOf, listedForMultiplayer } from '@open-northland/map-format';
import type { MapModel } from '../../model/index.js';
import { mapTexts } from '../../texts/map-texts.js';
import type { Check, Finding } from '../checker.js';
import { finding, MAP_SUBJECT, mainSubject } from './finding.js';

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

/**
 * The films a room leaves behind for a player who joins it, on a map listed for multiplayer: one
 * finding each, in the order the map lists them. `leftBehind` answers them for the map as it stands,
 * null while it does not know yet; the app measures what a room sends.
 */
export function filmsInRoom(leftBehind: (model: MapModel) => readonly AssetId[] | null): Check<MapModel> {
  const applies = (model: MapModel) =>
    listedForMultiplayer(model.meta.listing.types) &&
    model.meta.assets.some((asset) => assetKindOf(asset.type) === 'film');
  return {
    ids: ['texts.filmsStayBehind'],
    run(model) {
      if (!applies(model)) return [];
      // A film the map no longer lists may still stand in a measure taken before.
      const listed = new Set(model.meta.assets.map((asset) => asset.id));
      const films = (leftBehind(model) ?? []).filter((id) => listed.has(id));
      // One message for all, so they fold into one row that counts them.
      const message = { key: 'texts.filmsStayBehind', params: { count: films.length } };
      return films.map((asset) =>
        finding(model, 'texts.filmsStayBehind', mainSubject({ kind: 'asset', asset }), message, {
          kind: 'file',
          asset,
        }),
      );
    },
    known: (model) => !applies(model) || leftBehind(model) !== null,
  };
}
