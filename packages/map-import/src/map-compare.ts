import { jsonFingerprint } from '@open-northland/data';
import {
  encodeTerrain,
  type MapDocuments,
  type MapScope,
  type MapVersion,
  mapRulesFingerprint,
  mapVersion,
} from '@open-northland/map-format';

/**
 * How an incoming copy of a map stands to the copy held under the same map id: a later or an earlier
 * revision, the same revision with the same content, or the same revision with other content
 * ("another copy of the same revision", made by two people saving one map apart).
 */
export type MapCopyVerdict = 'newer' | 'older' | 'identical' | 'diverged';

/** What a person tells two copies of one map apart by. */
export interface MapCopyFacts {
  readonly revision: number;
  /** The author's version label and whether the copy changed since it was given; null without one. */
  readonly version: MapVersion | null;
  /** `identity.saved.at`, a UTC instant; null for a converted original, which has none. */
  readonly savedAt: string | null;
  readonly author: string | null;
}

export interface MapCopyComparison {
  readonly verdict: MapCopyVerdict;
  /** Whether the copies play by other rules (`mapRulesFingerprint`), so a game saved on the held copy
   *  stops loading once it is replaced. */
  readonly rulesDiffer: boolean;
  readonly incoming: MapCopyFacts;
  readonly held: MapCopyFacts;
}

const factsOf = ({ meta }: MapDocuments): MapCopyFacts => ({
  revision: meta.identity.revision,
  version: mapVersion(meta) ?? null,
  savedAt: meta.identity.saved?.at ?? null,
  author: meta.author?.name ?? null,
});

const scopeContent = ({ terrain, script, texts, briefing }: MapScope) => ({
  terrain: encodeTerrain(terrain),
  script,
  texts,
  briefing,
});

/**
 * The SHA-256 of what a map holds: every format document of the map and its sub-maps as the schemas
 * parse them, a terrain as `encodeTerrain` writes it, so neither key order, indentation nor a lane's
 * stored width counts. Assets count by the content hashes the meta document lists them by. Left out:
 * `identity.saved`, which an export of unsaved work stamps apart from the save that stores the same
 * documents, and the editor's document, which changes no revision.
 */
export function mapContentDigest(map: MapDocuments): string {
  const { saved: _saved, ...identity } = map.meta.identity;
  return jsonFingerprint({
    meta: { ...map.meta, identity },
    main: scopeContent(map.main),
    subMaps: [...map.subMaps].map(([id, scope]) => [id, scopeContent(scope)]),
  });
}

const rulesOf = (map: MapDocuments): string =>
  mapRulesFingerprint(
    {
      ...map.main,
      items: map.meta.items,
      peoples: map.meta.peoples,
      balance: map.meta.balance,
    },
    [...map.subMaps].map(([id, scope]) => ({ id, ...scope })),
  );

/**
 * How `incoming` stands to `held`, two copies of one map id, by `identity.revision` first and the
 * content digest at an equal revision. Revisions alone cannot tell two people's copies apart: each
 * counts its own saves, so a higher revision may be another line of work rather than a later one.
 * That is why a caller shows both sides' facts instead of trusting `newer`.
 */
export function compareMapCopies(incoming: MapDocuments, held: MapDocuments): MapCopyComparison {
  if (incoming.meta.header.map !== held.meta.header.map)
    throw new Error('compareMapCopies compares two copies of one map');
  const ahead = incoming.meta.identity.revision - held.meta.identity.revision;
  const verdict: MapCopyVerdict =
    ahead > 0
      ? 'newer'
      : ahead < 0
        ? 'older'
        : mapContentDigest(incoming) === mapContentDigest(held)
          ? 'identical'
          : 'diverged';
  return {
    verdict,
    rulesDiffer: rulesOf(incoming) !== rulesOf(held),
    incoming: factsOf(incoming),
    held: factsOf(held),
  };
}
