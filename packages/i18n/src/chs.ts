import { chsAccount } from './catalogs/chs-account.js';
import { chsBugReport } from './catalogs/chs-bug-report.js';
import { chsCampaign } from './catalogs/chs-campaign.js';
import { chsContent } from './catalogs/chs-content.js';
import { chsFilm } from './catalogs/chs-film.js';
import { chsGame } from './catalogs/chs-game.js';
import { chsKnowledge } from './catalogs/chs-knowledge.js';
import { chsMapCatalogue } from './catalogs/chs-map-catalogue.js';
import { chsNetwork } from './catalogs/chs-network.js';
import { chsNetworkRanked } from './catalogs/chs-network-ranked.js';
import { chsNetworkRelay } from './catalogs/chs-network-relay.js';
import { chsNetworkRoom } from './catalogs/chs-network-room.js';
import { chsRankedGame } from './catalogs/chs-ranked-game.js';
import { chsRanking } from './catalogs/chs-ranking.js';
import { chsRefusedMap } from './catalogs/chs-refused-map.js';
import { chsSurfaces } from './catalogs/chs-surfaces.js';
import type { Messages } from './en.js';

export const chs = {
  account: chsAccount,
  bugReport: chsBugReport,
  campaign: chsCampaign,
  film: chsFilm,
  knowledge: chsKnowledge,
  network: chsNetwork,
  mapCatalogue: chsMapCatalogue,
  refusedMap: chsRefusedMap,
  networkRoom: chsNetworkRoom,
  networkRanked: chsNetworkRanked,
  networkRelay: chsNetworkRelay,
  rankedGame: chsRankedGame,
  ranking: chsRanking,
  ...chsContent,
  ...chsSurfaces,
  ...chsGame,
} as const satisfies Messages;
