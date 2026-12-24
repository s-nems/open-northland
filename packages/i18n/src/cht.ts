import { chtAccount } from './catalogs/cht-account.js';
import { chtBugReport } from './catalogs/cht-bug-report.js';
import { chtCampaign } from './catalogs/cht-campaign.js';
import { chtContent } from './catalogs/cht-content.js';
import { chtFilm } from './catalogs/cht-film.js';
import { chtGame } from './catalogs/cht-game.js';
import { chtKnowledge } from './catalogs/cht-knowledge.js';
import { chtMapCatalogue } from './catalogs/cht-map-catalogue.js';
import { chtNetwork } from './catalogs/cht-network.js';
import { chtNetworkRanked } from './catalogs/cht-network-ranked.js';
import { chtNetworkRelay } from './catalogs/cht-network-relay.js';
import { chtNetworkRoom } from './catalogs/cht-network-room.js';
import { chtRankedGame } from './catalogs/cht-ranked-game.js';
import { chtRanking } from './catalogs/cht-ranking.js';
import { chtRefusedMap } from './catalogs/cht-refused-map.js';
import { chtSurfaces } from './catalogs/cht-surfaces.js';
import type { Messages } from './en.js';

export const cht = {
  account: chtAccount,
  bugReport: chtBugReport,
  campaign: chtCampaign,
  film: chtFilm,
  knowledge: chtKnowledge,
  network: chtNetwork,
  mapCatalogue: chtMapCatalogue,
  refusedMap: chtRefusedMap,
  networkRoom: chtNetworkRoom,
  networkRanked: chtNetworkRanked,
  networkRelay: chtNetworkRelay,
  rankedGame: chtRankedGame,
  ranking: chtRanking,
  ...chtContent,
  ...chtSurfaces,
  ...chtGame,
} as const satisfies Messages;
