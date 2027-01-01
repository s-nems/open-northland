import { jobCanPray } from '@open-northland/data';
import type { AiOrderOrigin } from '../../components/ai/order.js';
import {
  AttackOrder,
  addPaper,
  continueMatch,
  dropCampaignVideo,
  endMatchContinuation,
  Rider,
  setAlliedVision,
  setBioGroundWaived,
  setCustomRules,
  setDiplomacyStance,
  setFogMode,
  setMatchParticipants,
  setMissionsEnabled,
  setNeedsEnabled,
  setPeaceTime,
  setPlayerPlacementTribes,
  setProfessionProgression,
  setSeatInvulnerable,
  setSignpostNavigation,
  setStorageCapacityFactor,
  setUnplayedSeats,
} from '../../components/index.js';
import { assertNever } from '../../core/brand.js';
import { type Command, MAX_UNIT_MEMBER_ACTIONS, MAX_UNIT_ORDER_MEMBERS } from '../../core/commands/index.js';
import type { World } from '../../ecs/world.js';
import { setPaperRule } from '../chests/index.js';
import { chill } from '../conflict/frost.js';
import type { System, SystemContext } from '../context.js';
import { forceFinishConstruction } from '../economy/construction.js';
import { carriesFoodAmulet } from '../equipment/effects.js';
import { setHouseholdGoodUse } from '../family/home-quality.js';
import { moveOutOfUnfurnishedHomes } from '../family/lodging.js';
import { razePalisade } from '../lifecycle/cleanup.js';
import { sateEveryNeed } from '../lifecycle/needs/index.js';
import { setTempleFire } from '../lifecycle/temple/index.js';
import { surrenderSeat } from '../match/index.js';
import { type PeaceRefusal, peaceRefusal } from '../match/peace.js';
import { pressButton } from '../missions/buttons.js';
import { answerQuestion } from '../missions/questions.js';
import { payTribute } from '../missions/tributes.js';
// Deliberately the module, not the orders barrel: the handler reaches into
// `computer-player/assistant-counters.js` for the published-counter map, and routing that through the
// barrel would widen its import graph.
import { setAiControl } from '../orders/ai.js';
import { setConstructionPriority } from '../orders/construction-priority.js';
import { learn } from '../orders/education.js';
import {
  assignBuilder,
  assignHouse,
  assignHouseGroup,
  assignWorker,
  assignWorkerGroup,
  attackMoveUnit,
  attackUnit,
  cancelTraining,
  clearHaulFlag,
  declareDiplomacy,
  equipGood,
  explore,
  makeChild,
  marry,
  moveUnit,
  orderClaimAnimal,
  orderCoinDrill,
  orderNeed,
  orderOpenChest,
  placeSignpost,
  setAssistantArmorOrder,
  setAssistantCounter,
  setAssistantFoundFamilies,
  setAssistantGrant,
  setAssistantGrantAudience,
  setAssistantMoveFlags,
  setAssistantPostGraduates,
  setAssistantUpgradeTools,
  setAssistantWeaponOrder,
  setAssistantWeaponVeto,
  setDefenceMode,
  setGatherGood,
  setJob,
  setProductionCount,
  setProductionGoods,
  setRegeneration,
  setStance,
  setWorkFlag,
  trainSoldier,
  unassignBuilder,
  unassignHouse,
  unassignWorker,
  unequipGood,
} from '../orders/index.js';
import { obeyDespiteHunger } from '../orders/meal-break.js';
import { isQueuedOrder, queueBehindCurrentOrder } from '../orders/queue.js';
import { clearRallyPoint, setRallyPoint } from '../orders/rally-point.js';
import { setStorageMinimum } from '../orders/storage-minimum.js';
import { setStorePriority } from '../orders/store-priority.js';
import { setStoreSharing } from '../orders/store-sharing.js';
import { setPalisadeGateMode } from '../palisades/gate-control.js';
import { convertPalisadeGate, placePalisade, setPalisadeGate } from '../palisades/index.js';
import { personJobOf } from '../readviews/people/stage.js';
import { cancelRoadSite, placeRoadSite } from '../roads/sites.js';
import { wakeIdle } from '../settlers/planner/idle-replan.js';
import { marryPlaced, parentPlacedChild, spawnAnimalHerd, spawnSettler } from '../spawn/index.js';
import { applyTradeCommand, applyTradeOfferCommand, registerTradeAgreement } from '../trade/index.js';
import {
  attachToVehicleGroup,
  attackWithVehicle,
  boardVehicle,
  clearVehicleWantedOrder,
  createVehicle,
  detachBeforeOrder,
  detachFromVehicle,
  dockVehicle,
  driveCommandedVehicle,
  forcesDetach,
  isCommanderWalkOrder,
  isQueuedVehicleOrder,
  leaveCarrier,
  loadIntoVehicle,
  moveVehicle,
  orderAttachToVehicle,
  queueVehicleOrder,
  releaseHaulingCart,
  releasesHaulingCart,
  setVehicleStance,
  setVehicleWantedOrder,
  stopVehicle,
  unloadPeople,
} from '../vehicles/index.js';
import { VehicleOrderRoutes } from '../vehicles/order-routes.js';
import { authorizedCommand } from './authority.js';
import {
  debugErase,
  debugFillStockpile,
  debugKill,
  debugSetHealth,
  debugSetNeeds,
  debugTeleport,
} from './debug.js';
import { cancelUpgrade, placeBuilding, upgradeBuilding } from './placement.js';
import { demolish, demolishSignpost, dropGood, placeResource } from './world-edit.js';

/**
 * Apply the commands due this tick in the queue's order, then record each one for deterministic replay.
 * One the origin may not issue is recorded without being applied. Command variants own their payload
 * validation and treat stale ids as recoverable input, so one rejected order cannot abort the tick.
 */
export const commandSystem: System = (world, ctx) => {
  const pass: CommandPass = { orders: new VehicleOrderRoutes(), peaceRefused: new Set() };
  for (const queued of ctx.commands.drain(ctx.tick)) {
    const command = authorizedCommand(world, queued, ctx.terrain);
    if (command !== undefined) {
      const seatIssued = queued.origin === 'player' || queued.origin === 'ai';
      const origin =
        queued.origin === 'ai' && queued.decisionSource !== undefined
          ? { player: queued.player, source: queued.decisionSource }
          : undefined;
      applyCommand(world, ctx, command, pass, seatIssued, origin);
      wakeAddressed(world, command);
    }
    ctx.commands.record(ctx.tick, queued);
  }
};

/** An order acts on the tick it applies, so the settlers it names drop their idle wait. Every player order
 *  to a settler names it in `entity`, or its group in `members`; a debug edit waits like any change. */
function wakeAddressed(world: World, command: Command): void {
  if ('entity' in command) wakeIdle(world, command.entity);
  if ('members' in command) for (const member of command.members) wakeIdle(world, member.entity);
}

/** Tell a player once per pass that the peace refused a person's order of theirs, naming the first refused
 *  node, so a group order or a wall line raises one note however many orders it held back. */
function tellPeaceRefusal(ctx: SystemContext, pass: CommandPass, refusal: PeaceRefusal): void {
  if (pass.peaceRefused.has(refusal.player)) return;
  pass.peaceRefused.add(refusal.player);
  ctx.events.emit({ kind: 'peaceRefused', ...refusal });
}

/** What the commands of one pass share. */
interface CommandPass {
  /** The pass's vehicle gotos share their long routes, so a group order costs about one search. */
  readonly orders: VehicleOrderRoutes;
  /** The players already told this pass that the peace refused an order of theirs. */
  readonly peaceRefused: Set<number>;
}

/** `seatIssued`: the command came from a seat, a person's or a computer player's, whose placements keep
 *  to its site reach; map setup and the admin tools place anywhere. */
function applyCommand(
  world: World,
  ctx: SystemContext,
  command: Command,
  pass: CommandPass,
  seatIssued: boolean,
  origin?: AiOrderOrigin,
): void {
  // Original behavior (not yet confirmed in a running game): a food amulet makes an eat order a no-op,
  // including keeping its bearer's vehicle seat.
  if (
    command.kind === 'orderNeed' &&
    command.need === 'hunger' &&
    carriesFoodAmulet(world, ctx.content, command.entity)
  )
    return;
  // Reject prayer before an otherwise invalid order can remove a rider from its vehicle.
  if (
    command.kind === 'orderNeed' &&
    command.need === 'piety' &&
    !jobCanPray(ctx.content.jobs, personJobOf(world, ctx.content, command.entity))
  )
    return;
  // Nobody is sent, and nothing built, at a peace partner's door. A computer seat's planner hears no note.
  const refused = peaceRefusal(world, command);
  if (refused !== null) {
    if (origin === undefined) tellPeaceRefusal(ctx, pass, refused);
    return;
  }
  // A Shift-clicked order waits behind the settler's or vehicle's current one; an order that takes it at
  // once drops every order still waiting in its handler.
  if (isQueuedOrder(command) && queueBehindCurrentOrder(world, command, origin)) return;
  if (isQueuedVehicleOrder(command) && queueVehicleOrder(world, command, origin)) return;
  // A vehicle's commander hands a walk order to the vehicle. Any other settler crewing a vehicle is
  // taken off it before an order sends it elsewhere; one that may not leave (aboard a ship at sea)
  // keeps its seat and the order is dropped.
  if (isCommanderWalkOrder(command) && driveCommandedVehicle(world, ctx, command, pass.orders, origin))
    return;
  if (forcesDetach(command) && !detachBeforeOrder(world, ctx, command.entity)) return;
  if (releasesHaulingCart(command)) releaseHaulingCart(world, ctx, command.entity);
  switch (command.kind) {
    case 'setVehicleStanceGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      for (const { entity: vehicle } of command.members)
        setVehicleStance(world, { kind: 'setVehicleStance', vehicle, stance: command.stance });
      return;
    case 'moveVehicleGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      for (const { entity: vehicle, x, y } of command.members) {
        applyCommand(
          world,
          ctx,
          {
            kind: 'moveVehicle',
            vehicle,
            x,
            y,
            ...(command.attackMove ? { attackMove: true } : {}),
            ...(command.queued ? { queued: true } : {}),
          },
          pass,
          seatIssued,
          origin,
        );
      }
      return;
    case 'attackWithVehicleGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      for (const { entity: vehicle } of command.members)
        applyCommand(
          world,
          ctx,
          {
            kind: 'attackWithVehicle',
            vehicle,
            target: command.target,
            ...(command.queued ? { queued: true } : {}),
          },
          pass,
          seatIssued,
          origin,
        );
      return;
    case 'unitOrdersGroup':
      if (
        command.members.length > MAX_UNIT_ORDER_MEMBERS ||
        command.members.some((member) => member.actions.length > MAX_UNIT_MEMBER_ACTIONS)
      )
        return;
      for (const { entity, actions } of command.members) {
        for (const action of actions)
          applyCommand(world, ctx, { ...action, entity }, pass, seatIssued, origin);
      }
      return;
    case 'unitActionGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      for (const { entity } of command.members) {
        applyCommand(world, ctx, { ...command.action, entity }, pass, seatIssued, origin);
      }
      return;
    case 'moveUnitGroup':
    case 'attackMoveUnitGroup': {
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      const kind = command.kind === 'moveUnitGroup' ? 'moveUnit' : 'attackMoveUnit';
      for (const member of command.members) {
        applyCommand(
          world,
          ctx,
          { kind, ...member, ...(command.queued ? { queued: true } : {}) },
          pass,
          seatIssued,
          origin,
        );
      }
      return;
    }
    case 'attackUnitGroup':
    case 'setStanceGroup':
    case 'setRegenerationGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      for (const { entity } of command.members) {
        const single: Command =
          command.kind === 'attackUnitGroup'
            ? {
                kind: 'attackUnit',
                entity,
                target: command.target,
                ...(command.queued ? { queued: true } : {}),
                ...(command.assault ? { assault: true } : {}),
              }
            : command.kind === 'setStanceGroup'
              ? { kind: 'setStance', entity, mode: command.mode }
              : { kind: 'setRegeneration', entity, enabled: command.enabled };
        applyCommand(world, ctx, single, pass, seatIssued, origin);
      }
      return;
    case 'placeBuilding':
      placeBuilding(world, ctx, command, seatIssued);
      return;
    case 'spawnSettler':
      spawnSettler(world, ctx, command);
      return;
    case 'marryPlaced':
      marryPlaced(world, ctx, command);
      return;
    case 'parentPlacedChild':
      parentPlacedChild(world, ctx, command);
      return;
    case 'spawnAnimalHerd':
      spawnAnimalHerd(world, ctx, command);
      return;
    case 'createVehicle':
      createVehicle(world, ctx, command);
      return;
    case 'placeResource':
      placeResource(world, ctx, command);
      return;
    case 'placePalisade':
      placePalisade(world, ctx, command);
      return;
    case 'convertPalisadeGate':
      convertPalisadeGate(world, ctx, command);
      return;
    case 'setPalisadeGateMode':
      setPalisadeGateMode(world, command);
      return;
    case 'setPalisadeGate':
      setPalisadeGate(world, ctx, command);
      return;
    case 'demolishPalisade':
      razePalisade(world, ctx, command.palisade);
      return;
    case 'placeRoadSite':
      placeRoadSite(world, ctx, command);
      return;
    case 'cancelRoadSite':
      cancelRoadSite(world, ctx, command.roadSite);
      return;
    case 'dropGood':
      dropGood(world, ctx, command);
      return;
    case 'upgradeBuilding':
      upgradeBuilding(world, ctx, command);
      return;
    case 'cancelUpgrade':
      cancelUpgrade(world, command);
      return;
    case 'demolish':
      demolish(world, ctx, command);
      return;
    case 'demolishSignpost':
      demolishSignpost(world, command);
      return;
    case 'moveUnit':
      obeyDespiteHunger(world, ctx, command.entity, () => moveUnit(world, ctx, command, origin));
      return;
    case 'moveVehicle':
      moveVehicle(world, ctx, command, pass.orders, origin);
      return;
    case 'dockVehicle':
      dockVehicle(world, ctx, command, origin);
      return;
    case 'stopVehicle':
      stopVehicle(world, command);
      return;
    case 'attachToVehicle':
      orderAttachToVehicle(world, ctx, command);
      return;
    case 'attachToVehicleGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      attachToVehicleGroup(world, ctx, command);
      return;
    case 'detachFromVehicle':
      // A rider leaves its vehicle only: a trader aboard its pinned ship lands with its cart.
      if (!world.has(command.entity, Rider)) releaseHaulingCart(world, ctx, command.entity);
      detachFromVehicle(world, ctx, command);
      return;
    case 'boardVehicle':
      boardVehicle(world, ctx, command);
      return;
    case 'unloadPeople':
      unloadPeople(world, ctx, command);
      return;
    case 'setVehicleWanted':
      setVehicleWantedOrder(world, ctx, command);
      return;
    case 'clearVehicleWanted':
      clearVehicleWantedOrder(world, ctx, command);
      return;
    case 'loadIntoVehicle':
      loadIntoVehicle(world, ctx, command);
      return;
    case 'leaveCarrier':
      leaveCarrier(world, ctx, command);
      return;
    case 'attackMoveUnit':
      obeyDespiteHunger(world, ctx, command.entity, () => attackMoveUnit(world, ctx, command, origin));
      return;
    case 'setJob':
      setJob(world, ctx, command);
      return;
    case 'attackUnit':
      obeyDespiteHunger(world, ctx, command.entity, () => {
        attackUnit(world, ctx, command, origin);
        return world.tryGet(command.entity, AttackOrder)?.target === command.target;
      });
      return;
    case 'setStance':
      setStance(world, ctx, command);
      return;
    case 'setVehicleStance':
      setVehicleStance(world, command);
      return;
    case 'attackWithVehicle':
      attackWithVehicle(world, ctx, command, origin);
      return;
    case 'assignWorker':
      assignWorker(world, ctx, command);
      return;
    case 'assignWorkerGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      assignWorkerGroup(world, ctx, command);
      return;
    case 'unassignWorker':
      unassignWorker(world, ctx, command);
      return;
    case 'assignBuilder':
      assignBuilder(world, ctx, command);
      return;
    case 'unassignBuilder':
      unassignBuilder(world, ctx, command);
      return;
    case 'learn':
      learn(world, ctx, command);
      return;
    case 'trainSoldier':
      trainSoldier(world, ctx, command);
      return;
    case 'orderCoinDrill':
      orderCoinDrill(world, ctx, command);
      return;
    case 'cancelTraining':
      cancelTraining(world, command);
      return;
    case 'orderNeed':
      orderNeed(world, ctx, command);
      return;
    case 'setRegeneration':
      setRegeneration(world, command);
      return;
    case 'explore':
      obeyDespiteHunger(world, ctx, command.entity, () => explore(world, ctx, command));
      return;
    case 'setWorkFlag':
      setWorkFlag(world, ctx, command);
      return;
    case 'clearHaulFlag':
      clearHaulFlag(world, command);
      return;
    case 'setGatherGood':
      setGatherGood(world, ctx, command);
      return;
    case 'setHouseholdGoodUse':
      setHouseholdGoodUse(world, ctx, command);
      if (command.effect === 'lodging' && !command.allowed)
        moveOutOfUnfurnishedHomes(world, ctx, command.player);
      return;
    case 'setStorageMinimum':
      setStorageMinimum(world, ctx, command);
      return;
    case 'setStorePriority':
      setStorePriority(world, ctx, command);
      return;
    case 'setStoreSharing':
      setStoreSharing(world, ctx, command);
      return;
    case 'setConstructionPriority':
      setConstructionPriority(world, ctx, command);
      return;
    case 'setRallyPoint':
      setRallyPoint(world, ctx, command);
      return;
    case 'clearRallyPoint':
      clearRallyPoint(world, command);
      return;
    case 'setTempleFire':
      setTempleFire(world, ctx, command);
      return;
    case 'placeSignpost':
      obeyDespiteHunger(world, ctx, command.entity, () => placeSignpost(world, ctx, command, origin));
      return;
    case 'openChest':
      obeyDespiteHunger(world, ctx, command.entity, () => orderOpenChest(world, ctx, command));
      return;
    case 'claimAnimal':
      obeyDespiteHunger(world, ctx, command.entity, () => orderClaimAnimal(world, ctx, command));
      return;
    case 'grantPaper':
      addPaper(world, command.player, command.paper);
      return;
    case 'setSignpostNavigation':
      setSignpostNavigation(world, command.enabled);
      return;
    case 'setProfessionProgression':
      setProfessionProgression(world, command.enabled);
      return;
    case 'setProductionGoods':
      setProductionGoods(world, ctx, command);
      return;
    case 'setProductionCount':
      setProductionCount(world, ctx, command);
      return;
    case 'setDefenceMode':
      setDefenceMode(world, ctx, command);
      return;
    case 'marry':
      marry(world, ctx, command);
      return;
    case 'assignHouse':
      assignHouse(world, ctx, command);
      return;
    case 'assignHouseGroup':
      if (command.members.length > MAX_UNIT_ORDER_MEMBERS) return;
      assignHouseGroup(world, ctx, command);
      return;
    case 'unassignHouse':
      unassignHouse(world, ctx, command);
      return;
    case 'makeChild':
      makeChild(world, ctx, command);
      return;
    case 'equipGood':
      obeyDespiteHunger(world, ctx, command.entity, () => equipGood(world, ctx, command));
      return;
    case 'unequipGood':
      obeyDespiteHunger(world, ctx, command.entity, () => unequipGood(world, ctx, command));
      return;
    case 'setAssistantGrant':
      setAssistantGrant(world, ctx, command);
      return;
    case 'setAssistantGrantAudience':
      setAssistantGrantAudience(world, ctx, command);
      return;
    case 'setAssistantWeaponVeto':
      setAssistantWeaponVeto(world, ctx, command);
      return;
    case 'setAssistantArmorOrder':
      setAssistantArmorOrder(world, ctx, command);
      return;
    case 'setAssistantWeaponOrder':
      setAssistantWeaponOrder(world, ctx, command);
      return;
    case 'setAssistantCounter':
      setAssistantCounter(world, ctx, command);
      return;
    case 'setAssistantPostGraduates':
      setAssistantPostGraduates(world, command);
      return;
    case 'setAssistantMoveFlags':
      setAssistantMoveFlags(world, command);
      return;
    case 'setAssistantUpgradeTools':
      setAssistantUpgradeTools(world, command);
      return;
    case 'setAssistantFoundFamilies':
      setAssistantFoundFamilies(world, command);
      return;
    case 'setPlayerPlacementTribes':
      setPlayerPlacementTribes(world, ctx.content, command.player, command.tribes);
      return;
    case 'payTribute':
      payTribute(world, ctx, command);
      return;
    case 'pressButton':
      pressButton(world, ctx, command);
      return;
    case 'answerQuestion':
      answerQuestion(world, ctx, command);
      return;
    case 'declareDiplomacy':
      declareDiplomacy(world, command);
      return;
    case 'surrender':
      surrenderSeat(world, ctx, command.player);
      return;
    case 'attachTradeHouse':
    case 'detachTradeHouse':
    case 'setTradeImport':
    case 'setTradeImportLimits':
    case 'setTradeSettlement':
    case 'clearTradeImports':
    case 'setTradeOffer':
    case 'setTradeAgreementLimits':
    case 'setTradeShip':
      applyTradeCommand(world, ctx, command);
      return;
    case 'postTradeOffer':
    case 'withdrawTradeOffer':
      applyTradeOfferCommand(world, ctx, command);
      return;
    case 'addTradeAgreement':
      registerTradeAgreement(world, ctx, command);
      return;
    case 'setNeedsEnabled':
      setNeedsEnabled(world, command.enabled);
      if (!command.enabled) sateEveryNeed(world, ctx.tick - 1);
      return;
    case 'setMissionsEnabled':
      setMissionsEnabled(world, command.enabled, command.counterStarts);
      return;
    case 'setFogMode':
      setFogMode(world, command.mode);
      return;
    case 'setAlliedVision':
      setAlliedVision(world, command.enabled);
      return;
    case 'setStorageCapacity':
      setStorageCapacityFactor(world, command.factor);
      return;
    case 'setCustomRules':
      setCustomRules(world, command);
      return;
    case 'setPapersEnabled':
      setPaperRule(world, ctx, command.enabled);
      return;
    case 'setBioGroundWaived':
      setBioGroundWaived(world, command.waived);
      return;
    case 'setDiplomacy':
      setDiplomacyStance(world, command.from, command.to, command.state);
      return;
    case 'setPeaceTime':
      setPeaceTime(world, ctx.tick, command.untilTick, command.players);
      return;
    case 'endMatchContinuation':
      endMatchContinuation(world);
      break;
    case 'continueMatch':
      continueMatch(world, command.player);
      dropCampaignVideo(world);
      break;
    case 'setMatchParticipants':
      setMatchParticipants(
        world,
        command.players,
        command.victory,
        command.goals,
        command.goalSeats,
        command.duel,
      );
      return;
    case 'setUnplayedSeats':
      setUnplayedSeats(world, command.players);
      return;
    case 'setAiControl':
      for (const release of setAiControl(world, ctx, command)) {
        applyCommand(world, ctx, release, pass, seatIssued);
        wakeAddressed(world, release);
      }
      return;
    case 'debugKill':
      debugKill(world, ctx, command);
      return;
    case 'debugErase':
      debugErase(world, ctx, command);
      return;
    case 'debugSetHealth':
      debugSetHealth(world, ctx, command);
      return;
    case 'debugSetNeeds':
      // Commands apply before the tick's needs pass.
      debugSetNeeds(world, ctx.tick - 1, command);
      return;
    case 'debugFillStockpile':
      debugFillStockpile(world, ctx, command);
      return;
    case 'debugCompleteConstruction':
      forceFinishConstruction(world, ctx, command.target);
      return;
    case 'debugSetInvulnerable':
      setSeatInvulnerable(world, command.player, command.enabled);
      return;
    case 'debugTeleport':
      debugTeleport(world, ctx, command);
      return;
    case 'debugChill':
      chill(world, ctx, command.target, command.points);
      return;
    default:
      assertNever(command);
  }
}
