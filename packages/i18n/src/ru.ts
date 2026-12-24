import { ruAccount } from './catalogs/ru-account.js';
import { ruBugReport } from './catalogs/ru-bug-report.js';
import { ruCampaign } from './catalogs/ru-campaign.js';
import { ruContent } from './catalogs/ru-content.js';
import { ruFilm } from './catalogs/ru-film.js';
import { ruGame } from './catalogs/ru-game.js';
import { ruKnowledge } from './catalogs/ru-knowledge.js';
import { ruMapCatalogue } from './catalogs/ru-map-catalogue.js';
import { ruNetwork } from './catalogs/ru-network.js';
import { ruNetworkRanked } from './catalogs/ru-network-ranked.js';
import { ruNetworkRelay } from './catalogs/ru-network-relay.js';
import { ruNetworkRoom } from './catalogs/ru-network-room.js';
import { ruRankedGame } from './catalogs/ru-ranked-game.js';
import { ruRanking } from './catalogs/ru-ranking.js';
import { ruRefusedMap } from './catalogs/ru-refused-map.js';
import { ruSurfaces } from './catalogs/ru-surfaces.js';
import type { Messages } from './en.js';

export const ru = {
  account: ruAccount,
  bugReport: ruBugReport,
  campaign: ruCampaign,
  film: ruFilm,
  knowledge: ruKnowledge,
  network: ruNetwork,
  mapCatalogue: ruMapCatalogue,
  refusedMap: ruRefusedMap,
  networkRoom: ruNetworkRoom,
  networkRanked: ruNetworkRanked,
  networkRelay: ruNetworkRelay,
  rankedGame: ruRankedGame,
  ranking: ruRanking,
  ...ruContent,
  ...ruSurfaces,
  ...ruGame,
} as const satisfies Messages;
