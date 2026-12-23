import {
  components,
  type DiplomacyState,
  type MatchOutcome,
  type MatchRank,
  type Simulation,
} from '@open-northland/sim';
import { samePlainData } from '../last-answer-cache.js';
import type { AssistantFacts, WorldFacts } from './protocol.js';

const PLAYERS = components.MAX_PLAYERS;
const SEATS = Array.from({ length: PLAYERS }, (_, player) => player);

function readStances(sim: Simulation): { stances: DiplomacyState[]; met: boolean[] } {
  const stances: DiplomacyState[] = [];
  const met: boolean[] = [];
  for (const from of SEATS) {
    for (const to of SEATS) {
      stances.push(sim.diplomacyStance(from, to));
      met.push(sim.hasMetPlayer(from, to));
    }
  }
  return { stances, met };
}

function readAssistants(sim: Simulation): readonly AssistantFacts[] {
  return SEATS.map(
    (player): AssistantFacts => ({
      counters: sim.assistantCounters(player),
      grants: sim.assistantGrants(player),
      weaponVetoes: sim.assistantWeaponVetoes(player),
      withheldGrants: sim.assistantWithheldGrants(player),
      weaponOrders: {
        trainSword: sim.assistantWeaponOrder(player, 'trainSword'),
        trainSpear: sim.assistantWeaponOrder(player, 'trainSpear'),
        trainBow: sim.assistantWeaponOrder(player, 'trainBow'),
      },
      armorOrders: {
        trainSword: sim.assistantArmorOrder(player, 'trainSword'),
        trainSpear: sim.assistantArmorOrder(player, 'trainSpear'),
        trainBow: sim.assistantArmorOrder(player, 'trainBow'),
      },
      postsGraduates: sim.assistantPostsGraduates(player),
      movesFlags: sim.assistantMovesFlags(player),
      upgradesTools: sim.assistantUpgradesTools(player),
      foundsFamilies: sim.assistantFoundsFamilies(player),
    }),
  );
}

/** `held` when `next` lists the same entries, else `next`: an unchanged list keeps its identity. */
function sameOr<T>(held: readonly T[], next: readonly T[], same: (a: T, b: T) => boolean): readonly T[] {
  if (held.length !== next.length) return next;
  for (let i = 0; i < next.length; i++) if (!same(held[i] as T, next[i] as T)) return next;
  return held;
}

const sameRank = (a: MatchRank, b: MatchRank): boolean => a.player === b.player && a.outcome === b.outcome;

/** The per-frame reads that are no snapshot component, read off one sim for every seat, once per posted
 *  batch. The seat tables are re-read only when the sim's version over them moves, and every list is
 *  handed out as the same array while it holds the same entries, which {@link changedFacts} then skips
 *  by identity. */
export class WorldFactsReader {
  private diplomacyVersion: string | null = null;
  private stances: { stances: DiplomacyState[]; met: boolean[] } = { stances: [], met: [] };
  private assistantVersion: number | null = null;
  private assistants: readonly AssistantFacts[] = [];
  private matchOutcomes: readonly MatchOutcome[] = [];
  private ordersRefused: readonly boolean[] = [];
  private matchRanking: readonly MatchRank[] = [];

  constructor(private readonly sim: Simulation) {}

  read(): WorldFacts {
    const sim = this.sim;
    const diplomacyVersion = sim.diplomacyVersion();
    if (diplomacyVersion !== this.diplomacyVersion) {
      this.diplomacyVersion = diplomacyVersion;
      this.stances = readStances(sim);
    }
    const assistantVersion = sim.assistantVersion();
    if (assistantVersion !== this.assistantVersion) {
      this.assistantVersion = assistantVersion;
      this.assistants = readAssistants(sim);
    }
    const outcomes = SEATS.map((player) => sim.matchOutcome(player));
    this.matchOutcomes = sameOr(this.matchOutcomes, outcomes, (a, b) => a === b);
    const refused = SEATS.map((player) => sim.seatOrdersRefused(player));
    this.ordersRefused = sameOr(this.ordersRefused, refused, (a, b) => a === b);
    this.matchRanking = sameOr(this.matchRanking, sim.matchRanking(), sameRank);
    return {
      constructionPlots: sim.constructionPlots(),
      placementBlockerVersion: sim.placementBlockerVersion(),
      shipWaterVersion: sim.shipWaterVersion(),
      signpostReachVersion: sim.signpostReachVersion(),
      signpostBlockerVersion: sim.signpostBlockerVersion(),
      palisadeLayoutVersion: sim.palisadeLayoutVersion(),
      roadSitePlacementVersion: sim.roadSitePlacementVersion(),
      stances: this.stances.stances,
      met: this.stances.met,
      assistants: this.assistants,
      needsEnabled: sim.needsEnabled(),
      fogMode: sim.fogMode(),
      matchOutcomes: this.matchOutcomes,
      ordersRefused: this.ordersRefused,
      matchRanking: this.matchRanking,
      missionStatus: sim.missionStatus(),
    };
  }
}

/** The facts of `next` that differ from `last`; the lists compare by identity first, since the sim and
 *  {@link WorldFactsReader} hand out the same arrays while nothing changes. */
export function changedFacts(last: WorldFacts, next: WorldFacts): Partial<WorldFacts> {
  const changed: { -readonly [K in keyof WorldFacts]?: WorldFacts[K] } = {};
  if (next.constructionPlots !== last.constructionPlots) changed.constructionPlots = next.constructionPlots;
  if (next.placementBlockerVersion !== last.placementBlockerVersion)
    changed.placementBlockerVersion = next.placementBlockerVersion;
  if (next.shipWaterVersion !== last.shipWaterVersion) changed.shipWaterVersion = next.shipWaterVersion;
  if (next.signpostReachVersion !== last.signpostReachVersion)
    changed.signpostReachVersion = next.signpostReachVersion;
  if (next.signpostBlockerVersion !== last.signpostBlockerVersion)
    changed.signpostBlockerVersion = next.signpostBlockerVersion;
  if (next.palisadeLayoutVersion !== last.palisadeLayoutVersion)
    changed.palisadeLayoutVersion = next.palisadeLayoutVersion;
  if (next.roadSitePlacementVersion !== last.roadSitePlacementVersion)
    changed.roadSitePlacementVersion = next.roadSitePlacementVersion;
  if (next.stances !== last.stances && !samePlainData(next.stances, last.stances))
    changed.stances = next.stances;
  if (next.met !== last.met && !samePlainData(next.met, last.met)) changed.met = next.met;
  if (next.assistants !== last.assistants && !samePlainData(next.assistants, last.assistants))
    changed.assistants = next.assistants;
  if (next.needsEnabled !== last.needsEnabled) changed.needsEnabled = next.needsEnabled;
  if (next.fogMode !== last.fogMode) changed.fogMode = next.fogMode;
  if (next.matchOutcomes !== last.matchOutcomes) changed.matchOutcomes = next.matchOutcomes;
  if (next.ordersRefused !== last.ordersRefused) changed.ordersRefused = next.ordersRefused;
  if (next.matchRanking !== last.matchRanking) changed.matchRanking = next.matchRanking;
  if (next.missionStatus !== last.missionStatus && !samePlainData(next.missionStatus, last.missionStatus))
    changed.missionStatus = next.missionStatus;
  return changed;
}
