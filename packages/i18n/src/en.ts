import { enAccount } from './catalogs/en-account.js';
import { enBugReport } from './catalogs/en-bug-report.js';
import { enCampaign } from './catalogs/en-campaign.js';
import { enContent } from './catalogs/en-content.js';
import { enFilm } from './catalogs/en-film.js';
import { enGame } from './catalogs/en-game.js';
import { enKnowledge } from './catalogs/en-knowledge.js';
import { enMapCatalogue } from './catalogs/en-map-catalogue.js';
import { enNetwork } from './catalogs/en-network.js';
import { enNetworkRanked } from './catalogs/en-network-ranked.js';
import { enNetworkRelay } from './catalogs/en-network-relay.js';
import { enNetworkRoom } from './catalogs/en-network-room.js';
import { enRankedGame } from './catalogs/en-ranked-game.js';
import { enRanking } from './catalogs/en-ranking.js';
import { enRefusedMap } from './catalogs/en-refused-map.js';
import { enSurfaces } from './catalogs/en-surfaces.js';

export const en = {
  account: enAccount,
  bugReport: enBugReport,
  campaign: enCampaign,
  film: enFilm,
  knowledge: enKnowledge,
  network: enNetwork,
  mapCatalogue: enMapCatalogue,
  refusedMap: enRefusedMap,
  networkRoom: enNetworkRoom,
  networkRanked: enNetworkRanked,
  networkRelay: enNetworkRelay,
  rankedGame: enRankedGame,
  ranking: enRanking,
  ...enContent,
  ...enSurfaces,
  ...enGame,
} as const;

type DeepStrings<T> = { readonly [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

export type Messages = DeepStrings<typeof en>;
