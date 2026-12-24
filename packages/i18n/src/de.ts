import { deAccount } from './catalogs/de-account.js';
import { deBugReport } from './catalogs/de-bug-report.js';
import { deCampaign } from './catalogs/de-campaign.js';
import { deContent } from './catalogs/de-content.js';
import { deFilm } from './catalogs/de-film.js';
import { deGame } from './catalogs/de-game.js';
import { deKnowledge } from './catalogs/de-knowledge.js';
import { deMapCatalogue } from './catalogs/de-map-catalogue.js';
import { deNetwork } from './catalogs/de-network.js';
import { deNetworkRanked } from './catalogs/de-network-ranked.js';
import { deNetworkRelay } from './catalogs/de-network-relay.js';
import { deNetworkRoom } from './catalogs/de-network-room.js';
import { deRankedGame } from './catalogs/de-ranked-game.js';
import { deRanking } from './catalogs/de-ranking.js';
import { deRefusedMap } from './catalogs/de-refused-map.js';
import { deSurfaces } from './catalogs/de-surfaces.js';
import type { Messages } from './en.js';

export const de = {
  account: deAccount,
  bugReport: deBugReport,
  campaign: deCampaign,
  film: deFilm,
  knowledge: deKnowledge,
  network: deNetwork,
  mapCatalogue: deMapCatalogue,
  refusedMap: deRefusedMap,
  networkRoom: deNetworkRoom,
  networkRanked: deNetworkRanked,
  networkRelay: deNetworkRelay,
  rankedGame: deRankedGame,
  ranking: deRanking,
  ...deContent,
  ...deSurfaces,
  ...deGame,
} as const satisfies Messages;
