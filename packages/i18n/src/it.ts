import { itAccount } from './catalogs/it-account.js';
import { itBugReport } from './catalogs/it-bug-report.js';
import { itCampaign } from './catalogs/it-campaign.js';
import { itContent } from './catalogs/it-content.js';
import { itFilm } from './catalogs/it-film.js';
import { itGame } from './catalogs/it-game.js';
import { itKnowledge } from './catalogs/it-knowledge.js';
import { itMapCatalogue } from './catalogs/it-map-catalogue.js';
import { itNetwork } from './catalogs/it-network.js';
import { itNetworkRanked } from './catalogs/it-network-ranked.js';
import { itNetworkRelay } from './catalogs/it-network-relay.js';
import { itNetworkRoom } from './catalogs/it-network-room.js';
import { itRankedGame } from './catalogs/it-ranked-game.js';
import { itRanking } from './catalogs/it-ranking.js';
import { itRefusedMap } from './catalogs/it-refused-map.js';
import { itSurfaces } from './catalogs/it-surfaces.js';
import type { Messages } from './en.js';

export const it = {
  account: itAccount,
  bugReport: itBugReport,
  campaign: itCampaign,
  film: itFilm,
  knowledge: itKnowledge,
  network: itNetwork,
  mapCatalogue: itMapCatalogue,
  refusedMap: itRefusedMap,
  networkRoom: itNetworkRoom,
  networkRanked: itNetworkRanked,
  networkRelay: itNetworkRelay,
  rankedGame: itRankedGame,
  ranking: itRanking,
  ...itContent,
  ...itSurfaces,
  ...itGame,
} as const satisfies Messages;
