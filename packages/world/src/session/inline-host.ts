import {
  type EntitySnapshot,
  type ExportSaveOptions,
  exportSaveGame,
  type FogMode,
  type FogView,
  fogViewOfMask,
  type ScriptLandscapeType,
  type Simulation,
  SnapshotMirror,
  type WorldSnapshot,
} from '@open-northland/sim';
import { diagCadenceAt } from '../diag/session.js';
import { profiledInstrument, SystemProfile } from '../diag/system-profile.js';
import type { SessionHost } from './host.js';

const NO_LANDSCAPE_TYPES: readonly ScriptLandscapeType[] = [];
const NO_ENTITIES: readonly EntitySnapshot[] = [];

export interface InlineSessionHostOptions {
  /**
   * `mirror` (the default) reads snapshots off a `SnapshotMirror` fed by the sim's delta stream, the
   * path a host off the main thread serves, so the game exercises it before any worker exists. `live`
   * reads `Simulation.snapshot()` itself, for a test that stubs it, and names no departed entities.
   */
  readonly snapshots?: 'mirror' | 'live';
}

/** The host over a live simulation on the same thread: every read is the sim's own, taken at call time
 *  and resolved as it stands, so a test may still stub the sim's methods. */
export function inlineSessionHost(sim: Simulation, options: InlineSessionHostOptions = {}): SessionHost {
  const { snapshot, departed } =
    options.snapshots === 'live'
      ? { snapshot: () => sim.snapshot(), departed: () => NO_ENTITIES }
      : mirroredSnapshots(sim);
  const sharedFog = sharedFogMemo(sim);
  return {
    content: sim.content,
    get mapFingerprint() {
      return sim.mapFingerprint;
    },
    landscapeTypes: sim.terrain?.landscapes?.types ?? NO_LANDSCAPE_TYPES,
    missions: sim.missions,
    mapAiScript: sim.mapAiScript ?? [],

    get tick() {
      return sim.tick;
    },
    snapshot,
    departed,
    fogView: (player) => sim.fogView(player),
    sharedFogView: (players) => sharedFog.view(players),
    constructionPlots: () => sim.constructionPlots(),
    placementBlockerVersion: () => sim.placementBlockerVersion(),
    signpostReachVersion: () => sim.signpostReachVersion(),
    signpostReach: (player) => Promise.resolve(sim.signpostReach(player)),
    signpostBlockerVersion: () => sim.signpostBlockerVersion(),
    palisadeLayoutVersion: () => sim.palisadeLayoutVersion(),
    roadSitePlacementVersion: () => sim.roadSitePlacementVersion(),
    diplomacyStance: (from, to) => sim.diplomacyStance(from, to),
    hasMetPlayer: (viewer, other) => sim.hasMetPlayer(viewer, other),
    assistantCounters: (player) => sim.assistantCounters(player),
    assistantGrants: (player) => sim.assistantGrants(player),
    assistantWeaponVetoes: (player) => sim.assistantWeaponVetoes(player),
    assistantWithheldGrants: (player) => sim.assistantWithheldGrants(player),
    assistantArmorOrder: (player, intent) => sim.assistantArmorOrder(player, intent),
    assistantWeaponOrder: (player, intent) => sim.assistantWeaponOrder(player, intent),
    assistantPostsGraduates: (player) => sim.assistantPostsGraduates(player),
    assistantMovesFlags: (player) => sim.assistantMovesFlags(player),
    assistantUpgradesTools: (player) => sim.assistantUpgradesTools(player),
    assistantFoundsFamilies: (player) => sim.assistantFoundsFamilies(player),
    needsEnabled: () => sim.needsEnabled(),
    fogMode: () => sim.fogMode(),
    matchOutcome: (player) => sim.matchOutcome(player),
    seatOrdersRefused: (seat) => sim.seatOrdersRefused(seat),
    matchRanking: () => sim.matchRanking(),
    missionStatus: () => sim.missionStatus(),

    tickEvents: () => sim.events.current(),
    tickDiagnostics: () => {
      const cadence = diagCadenceAt(sim.tick);
      if (cadence === null) {
        return Promise.reject(new Error(`the session took no diagnostics at tick ${sim.tick}`));
      }
      return Promise.resolve({
        hash: sim.hashState(),
        violations: cadence.invariants ? sim.checkInvariants() : null,
      });
    },
    hashState: () => Promise.resolve({ tick: sim.tick, hash: sim.hashState() }),

    placementProbe: (look, area, ask) => Promise.resolve(sim.placementAnswer(look, area, ask)),
    shipWaterVersion: () => sim.shipWaterVersion(),
    shipWaterProbe: (look, area, player) => Promise.resolve(sim.shipWaterGrid(look, area, player)),
    formationSlots: (...args) => Promise.resolve(sim.formationSlots(...args)),
    signpostProbe: (player, area) => Promise.resolve(sim.signpostAnswer(player, area)),
    palisadeProbe: (gfxIndex, area, player) => Promise.resolve(sim.palisadeAnswer(gfxIndex, area, player)),
    roadSiteProbe: (area) => Promise.resolve(sim.roadSiteAnswer(area)),
    palisadeGateProbe: (hx, hy, closedGates, player) =>
      Promise.resolve(sim.palisadeGateProbe(hx, hy, closedGates, player)),
    palisadeGateSites: (closedGates, player) => Promise.resolve(sim.palisadeGateSites(closedGates, player)),
    ownPalisadeNodes: (player) => Promise.resolve(sim.ownPalisadeNodeSet(player)),
    mooringProbe: (vehicle) => Promise.resolve(sim.mooringAnswer(vehicle)),

    unlockStatus: (kind, typeId, tribe, player) =>
      Promise.resolve(sim.unlockStatus(kind, typeId, tribe, player)),
    buildTribes: (player) => Promise.resolve(sim.buildTribes(player)),
    canChooseJob: (entity, jobType) => Promise.resolve(sim.canChooseJob(entity, jobType)),
    hasEarnedGood: (entity, goodType) => Promise.resolve(sim.hasEarnedGood(entity, goodType)),
    equipPickList: (entity, group) => Promise.resolve(sim.equipPickList(entity, group)),
    equipPicksForSelection: (entities) => Promise.resolve(sim.equipPicksForSelection(entities)),
    standsTo: (entity) => Promise.resolve(sim.standsTo(entity)),
    computerApprentices: (player) => Promise.resolve(sim.computerApprentices(player)),
    computerIntel: (player) => Promise.resolve(sim.computerIntel(player)),
    canUnloadPeople: (vehicle) => Promise.resolve(sim.canUnloadPeople(vehicle)),
    workStatus: (entity) => Promise.resolve(sim.workStatus(entity)),
    constructionSupply: (site) => Promise.resolve(sim.constructionSupply(site)),
    papers: (player) => Promise.resolve(sim.papers(player)),
    diplomacyLocked: (a, b) => Promise.resolve(sim.diplomacyLocked(a, b)),
    goodsTradedWith: (player, partner) => Promise.resolve(sim.goodsTradedWith(player, partner)),
    openTributes: (payer) => Promise.resolve(sim.openTributes(payer)),
    shownButtons: (player) => Promise.resolve(sim.shownButtons(player)),
    openQuestions: (player) => Promise.resolve(sim.openQuestions(player)),
    tradeOffersOf: (partner) => Promise.resolve(sim.tradeOffersOf(partner)),
    tradeOffersAt: (house) => Promise.resolve(sim.tradeOffersAt(house)),
    traderView: (trader) => Promise.resolve(sim.traderView(trader)),
    tradeHousesAttachableBy: (trader) => Promise.resolve(sim.tradeHousesAttachableBy(trader)),
    tradeShipsPinnableBy: (trader) => Promise.resolve(sim.tradeShipsPinnableBy(trader)),
    vehiclesAttachableBy: (settler) => Promise.resolve(sim.vehiclesAttachableBy(settler)),
    missionBriefingHistory: (viewer) => Promise.resolve(sim.missionBriefingHistory(viewer)),
    missionBriefingPage: (viewer) => Promise.resolve(sim.missionBriefingPage(viewer)),
    missionHuman: (id) => Promise.resolve(sim.missionHuman(id)),
    missionCentre: (kind, id) => Promise.resolve(sim.missionCentre(kind, id)),
    missionPresentation: () => Promise.resolve(sim.missionPresentation()),
    infoLines: (player) => Promise.resolve(sim.infoLines(player)),
    matchGoalProgress: (player) => Promise.resolve(sim.matchGoalProgress(player)),
    playerLedger: (player) => Promise.resolve(sim.playerLedger(player)),
    playerHistory: (player, fromTick, toTick) => Promise.resolve(sim.playerHistory(player, fromTick, toTick)),
    playerDeathLog: (player, fromTick) => Promise.resolve(sim.playerDeathLog(player, fromTick)),
    playerCombat: (player) => Promise.resolve(sim.playerCombat(player)),
    playerScore: (player, fromTick, toTick) => Promise.resolve(sim.playerScore(player, fromTick, toTick)),
    playerBuildings: (player) => Promise.resolve(sim.playerBuildings(player)),
    landscapeEdits: () => Promise.resolve(sim.landscapeEdits()),
    exportSave: (options?: ExportSaveOptions) => Promise.resolve(exportSaveGame(sim, options)),

    commandLog: () => Promise.resolve(sim.commands.log),
    installInstruments: ({ profile, spans }) => {
      const kept = profile ? new SystemProfile() : null;
      sim.setInstrument(profiledInstrument(kept, spans));
      return kept === null ? null : { rows: () => Promise.resolve(kept.rows()), reset: () => kept.reset() };
    },
    run: (ticks) => Promise.resolve(sim.run(ticks)),
    settled: () => Promise.resolve(),
  };
}

/** Pull the sim's pending changes into the mirror on every read, so a frame between ticks reads the
 *  same snapshot object and a stepped tick reads a new one; either read pulls, so their order within a
 *  frame does not matter. */
function mirroredSnapshots(sim: Simulation): Pick<SessionHost, 'snapshot' | 'departed'> {
  const deltas = sim.snapshotDeltas();
  const mirror = new SnapshotMirror();
  const pull = (): SnapshotMirror => {
    const delta = deltas.next();
    if (delta !== null) mirror.apply(delta);
    return mirror;
  };
  return {
    snapshot: (): WorldSnapshot => pull().snapshot(),
    departed: (): readonly EntitySnapshot[] => pull().departed,
  };
}

/** The shared view is a fresh mask union, so it is rebuilt only when a mask, the mode or the seat list
 *  (by identity: the viewer asks with one array) changed; a frame between vision rebuilds reads the
 *  last one. */
function sharedFogMemo(sim: Simulation): { view(players: readonly number[]): FogView | null } {
  let seats: readonly number[] | null = null;
  let mode: FogMode | null = null;
  let generation: number | null = null;
  let view: FogView | null = null;
  return {
    view: (players) => {
      const nextGeneration = sim.fog?.generation ?? null;
      if (players !== seats || sim.fogMode() !== mode || nextGeneration !== generation) {
        seats = players;
        mode = sim.fogMode();
        generation = nextGeneration;
        const answer = sim.sharedFogMaskAnswer(players);
        view = answer === null ? null : fogViewOfMask(answer);
      }
      return view;
    },
  };
}
