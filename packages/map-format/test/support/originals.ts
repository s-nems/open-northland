import { type CorpusMap, headerOf, smallScope } from './corpus.js';

/**
 * Converted originals as the importer writes them, invented like the rest of the corpus: Cold Fjord
 * holds what only a converted original holds, a converted page and the original's origin and campaign
 * place; the others vary its origin and listing.
 */
const CAMPAIGN_PLACE = { campaign: 2, mission: 5 } as const;
const SOURCE_REVISION = 4;
/** The seat of the human player; two computer seats follow it. */
const PLAYER_SEAT = 0;

/** The seats an original lists: the player and two computer seats. */
const originalSeats = [
  { seat: PLAYER_SEAT, control: 'human', tribe: 'fjordfolk', color: 'blue' },
  { seat: 1, control: 'computer', tribe: 'marshfolk', color: 'red' },
  { seat: 2, control: 'computer', tribe: 'marshfolk', color: 'green' },
];

const COLD_FJORD = 'cold_fjord';
const coldHeader = headerOf(COLD_FJORD);
const coldFjord: CorpusMap = {
  id: COLD_FJORD,
  meta: {
    header: coldHeader('meta'),
    identity: { revision: 1 },
    title: { pol: 'Zimny fiord' },
    language: 'pol',
    origin: {
      kind: 'original',
      folder: 'cold fjord',
      game: 'northland',
      copyOf: { map: 'old_fjord', revision: SOURCE_REVISION },
    },
    listing: {
      types: ['campaign'],
      music: 'cultureFranken',
      campaignMission: CAMPAIGN_PLACE,
      traits: {
        style: 'story',
        nation: 'viking',
        difficulty: 'easy',
        length: 'long',
        resources: 'low',
        terrain: 'land',
      },
    },
    subMaps: [],
    assets: [],
  },
  main: {
    ...smallScope(coldHeader, undefined, { seats: originalSeats }),
    briefing: {
      header: coldHeader('briefing'),
      pages: [
        {
          id: 'pg3',
          label: 'Strona 3',
          converted: {
            pol: [
              { kind: 'paragraph', style: 'body', words: 'Fiord zamarza.' },
              { kind: 'views', views: [{ kind: 'node', hx: 1, hy: 1 }] },
            ],
          },
        },
      ],
    },
  },
  subMaps: new Map(),
  assets: [],
};

/** A converted original that differs from Cold Fjord in `origin`, `listing` and the `script` fields it
 *  adds. */
function plainOriginal(
  id: string,
  origin: object,
  listing: object,
  script: Readonly<Record<string, unknown>> = {},
): CorpusMap {
  const header = headerOf(id);
  return {
    id,
    meta: {
      header: header('meta'),
      identity: { revision: 1 },
      title: { pol: id },
      language: 'pol',
      origin: { kind: 'original', ...origin },
      listing,
      subMaps: [],
      assets: [],
    },
    main: smallScope(header, undefined, { ...script, seats: originalSeats }),
    subMaps: new Map(),
    assets: [],
  };
}

export const ORIGINALS: readonly CorpusMap[] = [
  coldFjord,
  plainOriginal(
    'pale_fjord',
    { game: 'asgard' },
    {
      types: ['singlePlayer'],
      traits: { style: 'economic', nation: 'saracen', length: 'short', resources: 'medium' },
    },
  ),
  plainOriginal(
    'wonder_fjord',
    { game: 'wonder' },
    { types: ['demo'], traits: { style: 'survival', nation: 'byzantine', difficulty: 'medium' } },
  ),
  plainOriginal('race_fjord', {}, { types: ['singlePlayer'], traits: { style: 'race' } }),
  plainOriginal('swift_fjord', {}, { types: ['singlePlayer'], traits: { style: 'speedrun' } }),
  plainOriginal(
    'bare_fjord',
    {},
    { types: ['multiplayer'] },
    {
      lobby: { offers: [{ seat: PLAYER_SEAT, allowed: ['human'] }] },
    },
  ),
];
