import { isSeatUnplayed } from '../../../components/index.js';
import { scriptButton } from '../buttons.js';
import { lineNow, movePlace } from '../live-lines.js';
import { type MissionPass, reportUnhandled, setMissionActive } from '../pass.js';
import { scriptQuestion } from '../questions.js';
import {
  MAX_RESULT_RUN_DEPTH,
  MAX_RESULT_RUNS_PER_PASS,
  type MissionResultOp,
  resultsRunBy,
} from '../script.js';
import {
  setHousesBehaviourBit,
  setHumansBehaviour,
  setHumansBehaviourInArea,
  setImportMarker,
  setPlayerBehaviour,
} from './behaviour.js';
import {
  dressScriptedHumans,
  setScriptedHumansFrostBlows,
  setScriptedHumansHitpoints,
  setScriptedHumansScale,
} from './body.js';
import { allowCampaignMap, playCampaignVideo } from './campaign.js';
import { setRandomChest } from './chests.js';
import { writeScriptCounter } from './counters.js';
import { equipScriptedHumans, replaceScriptedWeapon } from './equipment.js';
import { setScriptedHumansFightExperience } from './experience.js';
import { addFishInArea, removeFishInArea } from './fish.js';
import {
  addGoodsToAnyStock,
  addGoodsToArea,
  addGoodsToHouses,
  addGoodsToVehicles,
  removeGoodsFromArea,
} from './goods.js';
import {
  applyEffectInArea,
  applyEffectToHumans,
  damageHousesInArea,
  damageHumans,
  damageHumansInArea,
  healHumans,
  healHumansInArea,
  healHumansInAreaBy,
  killHumans,
} from './health.js';
import { repairScriptedHouses, setScriptedHitpoints } from './hitpoints.js';
import { placeScriptedHouse, setHouseLandscapeOverlay, setScriptedHouseLevel } from './houses.js';
import { scriptInfoLine } from './info.js';
import { editScriptedLandscape } from './landscape.js';
import {
  dockScriptedVehicles,
  holdScriptedAnimals,
  moveUnitsInArea,
  sendScriptedAnimals,
  sendScriptedVehicles,
  sendScriptedVehiclesAlongRoute,
  stopPlayerHumans,
  teleportScriptedHumans,
} from './movement.js';
import { stampHumansInRange, stampPlayerHumans } from './object-id.js';
import {
  handAnimalsToPlayer,
  handAreaToPlayer,
  handHousesToPlayer,
  handHumansToPlayer,
  handPlayerToPlayer,
} from './ownership.js';
import {
  clearScriptedHighlights,
  fixScriptedCamera,
  highlightScripted,
  moveScriptedCamera,
  nameScriptedHuman,
  playScriptedCutscene,
  playScriptedFilm,
  playScriptedMusic,
  playScriptedSound,
  selectScriptedHuman,
  setScriptedAreaMarkers,
  setScriptedDarkness,
  setScriptedGuiMarker,
  setScriptedImportMarker,
  setScriptedWeather,
  showScriptedNotice,
  startScriptedEarthquake,
  unfixScriptedCamera,
} from './presentation.js';
import { switchOnRandomMissions } from './random-rules.js';
import { receivingSeat } from './receiving-seat.js';
import {
  removeHumansNearPoint,
  removeScriptedAnimals,
  removeScriptedHouses,
  removeScriptedHumans,
} from './remove.js';
import { sendScriptedHumans, sendScriptedHumansAlongRoute } from './scripted-march.js';
import { retribeHanded } from './seat-tribes.js';
import { turnScriptedAnimalsIntoHumans, turnScriptedHumansIntoAnimals } from './shapeshift.js';
import { spawnScriptedAnimal, spawnScriptedHumans } from './spawn.js';
import {
  declareScriptedVerdict,
  exploreScriptedArea,
  exploreScriptedAreaFor,
  limitScriptedSight,
  lockScriptedStance,
  setScriptedAiFlag,
  setScriptedLootless,
  setScriptedStance,
} from './standing.js';
import { grantUnlock } from './tech.js';
import { scriptTribute } from './tributes.js';
import {
  attachScriptedHumans,
  detachScriptedHumans,
  handVehiclesToPlayer,
  removeScriptedVehicles,
  removeScriptedVehiclesWithCrews,
  renumberScriptedVehicles,
  spawnScriptedVehicle,
  stampVehiclesInRange,
  stampVehiclesOnContinent,
} from './vehicles.js';
import { setScriptedWallGate } from './wall-gates.js';

/** Run mission `index`'s results in order, each with its live values read as it comes up. */
export function runResults(pass: MissionPass, index: number, results: readonly MissionResultOp[]): void {
  pass.resultsRunning ??= [];
  const running = pass.resultsRunning;
  running.push(index);
  for (const result of results) {
    const now = lineNow(pass, result);
    if (now !== undefined) executeResult(pass, index, now);
  }
  running.pop();
}

/**
 * Our line: run mission `target`'s results in place of the line, its goals unjudged and its active flag
 * untouched. A target already running, which would loop, or past the run limits reports and runs nothing.
 */
function runMissionResults(pass: MissionPass, index: number, target: number): void {
  const results = resultsRunBy(pass.script, target);
  const running = pass.resultsRunning ?? [];
  const runs = pass.resultRuns ?? 0;
  if (
    results === undefined ||
    running.includes(target) ||
    running.length > MAX_RESULT_RUN_DEPTH ||
    runs >= MAX_RESULT_RUNS_PER_PASS
  ) {
    pass.reportFailed(index, 'RunMissionResults');
    return;
  }
  pass.resultRuns = runs + 1;
  runResults(pass, target, results);
}

/** Execute one result of mission `index`. An opcode with no executor is reported and does nothing;
 *  nothing here throws, because a corpus script must never halt a running world. */
export function executeResult(pass: MissionPass, index: number, result: MissionResultOp): void {
  // Project rule: a seat nobody plays receives nothing, so a wave a map writes for every seat stands
  // no army in a base nobody plays.
  const seat = receivingSeat(result);
  if (seat !== null && isSeatUnplayed(pass.world, seat)) return;
  switch (result.opcode) {
    case 'AllowMap':
      allowCampaignMap(pass, index, result.campaignId, result.mapId);
      return;
    case 'Mission quit and play video':
      playCampaignVideo(pass, index, result.amount);
      return;
    case 'SetHouseOverlayState':
      setHouseLandscapeOverlay(pass, result.objectId, result.extra, result.flag);
      return;
    case 'StartSubMission':
      // Any pair, a negative one too: a number past 32 bits wraps at conversion, on both sides of the
      // pair; the app refuses a pair no map lists.
      if (pass.subMission?.kind !== 'end')
        pass.subMission = {
          kind: 'start',
          campaignId: result.campaignId,
          mapId: result.mapId,
          mission: index,
        };
      return;
    case 'EndSubMission':
      pass.subMission = { kind: 'end', mission: index };
      return;
    case 'SetLandscape':
    case 'RemoveLandscape':
    case 'RemoveLandscapesInArea':
    case 'RemoveFXWaveLandscapeInArea':
    case 'RemoveFXSmokeLandscapeInArea':
    case 'RemoveBlockerLandscapeInArea':
    case 'RemoveFX1LandscapeInArea':
    case 'RemoveFX2LandscapeInArea':
    case 'RemoveLandscapeTypeInArea':
    case 'SetHouseBuildForbiddenArea':
    case 'SetVertexColor':
    case 'SetVertexColorOnLand':
      editScriptedLandscape(pass, index, result);
      return;
    case '1 Open/0 CloseWallGate':
      setScriptedWallGate(pass, index, result);
      return;
    case 'None':
      return;
    case 'ActivateMission':
      setMissionActive(pass, result.missionIndex, true);
      return;
    case 'DeactivateMission':
      setMissionActive(pass, result.missionIndex, false);
      return;
    case 'DisableAll':
      for (const record of pass.records) record.active = false;
      return;
    case 'ActivateRandomMissions':
      switchOnRandomMissions(pass, result.missionIndexes, result.count);
      return;
    case 'RunMissionResults':
      runMissionResults(pass, index, result.missionIndex);
      return;
    case 'MovePlace':
      movePlace(pass, result);
      return;
    case 'SetCounter':
    case 'AddToCounter':
      writeScriptCounter(pass, index, result);
      return;
    case 'SetVisible': {
      const target = pass.records[result.missionIndex];
      if (target !== undefined) target.visible = result.flag;
      return;
    }
    case 'Exit':
      pass.ctx.events.emit({ kind: 'missionExit', mission: index });
      return;
    case 'SetHuman':
      spawnScriptedHumans(pass, result, 1);
      return;
    case 'SetHumanX':
      spawnScriptedHumans(pass, result, result.amount);
      return;
    case 'SetAnimal':
      spawnScriptedAnimal(pass, result);
      return;
    case 'SetVehicle':
      spawnScriptedVehicle(pass, index, result);
      return;
    case 'RemoveVehicles':
      removeScriptedVehicles(pass, result.vehicleId);
      return;
    case 'RemoveVehiclesWithMissionId':
      removeScriptedVehiclesWithCrews(pass, result.vehicleId, result.flag);
      return;
    case 'ChangeVehiclesPlayerId':
      retribeHanded(pass, index, result.opcode, handVehiclesToPlayer(pass, result.vehicleId, result.player));
      return;
    case 'AttachHumanToVehicle':
      attachScriptedHumans(pass, result.humanId, result.vehicleId);
      return;
    case 'DetachHumanFromVehicle':
      detachScriptedHumans(pass, result.humanId);
      return;
    case 'ChangeMissionIdOfVehicles':
      renumberScriptedVehicles(pass, result.vehicleId, result.index);
      return;
    case 'ChangeMissionIdOfVehiclesInRange':
      stampVehiclesInRange(pass, result.player, result.vehicleId, result.point, result.range);
      return;
    case 'ChangeMissionIdOfPlayersVehiclesOnContinent':
      stampVehiclesOnContinent(pass, result.player, result.point, result.vehicleId);
      return;
    case 'SetRandomChestOnPosition':
    case 'SetRandomChestOnRandomPos':
      setRandomChest(pass, index, result);
      return;
    case 'SetHouse':
      placeScriptedHouse(pass, index, result);
      return;
    case 'SetHouseExtensionLevel':
      setScriptedHouseLevel(pass, index, result);
      return;
    case 'RemoveHumans':
      removeScriptedHumans(pass, result.humanId);
      return;
    case 'RemoveAnimals':
      removeScriptedAnimals(pass, result.objectId);
      return;
    case 'RemoveHouses':
      removeScriptedHouses(pass, result.objectId);
      return;
    case 'ChangeHumanPlayerId':
      retribeHanded(pass, index, result.opcode, handHumansToPlayer(pass, result.humanId, result.player));
      return;
    case 'ChangeHousesPlayerId':
      retribeHanded(pass, index, result.opcode, handHousesToPlayer(pass, result.objectId, result.player));
      return;
    case 'ChangePlayerPlayerId':
      retribeHanded(pass, index, result.opcode, handPlayerToPlayer(pass, result.player, result.otherPlayer));
      return;
    case 'ChangePlayerIdInArea':
      retribeHanded(pass, index, result.opcode, handAreaToPlayer(pass, result));
      return;
    case 'ChangeAnimalPlayerIdInArea':
      handAnimalsToPlayer(pass, result);
      return;
    case 'ChangeMissionIdOfPlayer':
      stampPlayerHumans(pass, result.player, result.humanId);
      return;
    case 'SendHuman':
      sendScriptedHumans(pass, result);
      return;
    case 'SendHumanAlongRoute':
      sendScriptedHumansAlongRoute(pass, result);
      return;
    case 'SendVehicle':
      sendScriptedVehicles(pass, result.vehicleId, result.point);
      return;
    case 'SendVehicleAlongRoute':
      sendScriptedVehiclesAlongRoute(pass, result);
      return;
    case 'SendAnimals':
      sendScriptedAnimals(pass, result);
      return;
    case 'SetAnimalsHoldPlace':
      holdScriptedAnimals(pass, result.objectId, result.active);
      return;
    case 'DockVehicle':
      dockScriptedVehicles(pass, result.vehicleId, result.point);
      return;
    case 'MoveHuman':
      teleportScriptedHumans(pass, result.humanId, result.point);
      return;
    case 'MoveUnitsInArea':
      moveUnitsInArea(pass, result);
      return;
    case 'StopHumanByPlayerId':
      stopPlayerHumans(pass, result.player);
      return;
    case 'RemoveHumansNearPos':
      removeHumansNearPoint(pass, result.point, result.range);
      return;
    case 'HealHumansInArea':
      healHumansInArea(pass, result.point, result.range);
      return;
    case 'EquipHumans':
      equipScriptedHumans(pass, index, result);
      return;
    case 'ReplaceHumansWeapon':
      replaceScriptedWeapon(pass, index, result);
      return;
    case 'SetHumansHitpoints':
      setScriptedHumansHitpoints(pass, result.humanId, result.hitpoints);
      return;
    case 'SetHumansScale':
      setScriptedHumansScale(pass, result.humanId, result.scalePct);
      return;
    case 'SetHumansFrostBlows':
      setScriptedHumansFrostBlows(pass, result.humanId, result.active);
      return;
    case 'SetHumansFightExperience':
      setScriptedHumansFightExperience(pass, result.humanId, result.fightPoints);
      return;
    case 'TurnHumansIntoAnimals':
      turnScriptedHumansIntoAnimals(pass, result);
      return;
    case 'TurnAnimalsIntoHumans':
      turnScriptedAnimalsIntoHumans(pass, result);
      return;
    case 'RemoveHPsOfHousesInArea':
    case 'RemoveHPsOfHousesInAreaX':
      damageHousesInArea(pass, result);
      return;
    case 'DamageHumansInArea':
      damageHumansInArea(pass, result);
      return;
    case 'DamageHumans':
      damageHumans(pass, result);
      return;
    case 'KillHumans':
      killHumans(pass, result);
      return;
    case 'DressHumans':
      dressScriptedHumans(pass, result.humanId, result.palettes);
      return;
    case 'HealHumansInAreaBy':
      healHumansInAreaBy(pass, result);
      return;
    case 'HealHumans':
      healHumans(pass, result);
      return;
    case 'SetHumansBehaviourInArea':
      setHumansBehaviourInArea(pass, result);
      return;
    case 'ApplyEffectInArea':
      applyEffectInArea(pass, result);
      return;
    case 'ApplyEffectToHumans':
      applyEffectToHumans(pass, result);
      return;
    case 'RepairHouses':
      repairScriptedHouses(pass, result);
      return;
    case 'SetHousesHitpoints':
    case 'SetVehiclesHitpoints':
      setScriptedHitpoints(pass, result);
      return;
    case 'AddFishInArea':
      addFishInArea(pass, index, result);
      return;
    case 'RemoveFishInArea':
      removeFishInArea(pass, index, result);
      return;
    case 'ShowNotice':
      showScriptedNotice(pass, index, result);
      return;
    case 'HighlightControl':
    case 'HighlightBuilding':
    case 'HighlightHumans':
      highlightScripted(pass, index, result);
      return;
    case 'ClearHighlights':
      clearScriptedHighlights(pass, index, result);
      return;
    case 'PlayMusic':
      playScriptedMusic(pass, index, result);
      return;
    case 'PlayVideo':
      playScriptedFilm(pass, index, result);
      return;
    case 'SetHumanBehaviourFlag':
      setHumansBehaviour(pass, result.humanId, result.amount, result.flag);
      return;
    case 'SetPlayerBehaviourFlag':
      setPlayerBehaviour(pass, result.player, result.amount, result.flag);
      return;
    case 'SetImportHumanFlag':
      setImportMarker(pass, result.humanId, result.flag);
      return;
    case 'SetHouseBehaviourFlag':
      setHousesBehaviourBit(pass, result.objectId, result.index, result.flag);
      return;
    case 'ChangeMissionIdOfHumanInRange':
    case 'ChangeHumanObjectIdInArea':
      stampHumansInRange(pass, result.player, result.humanId, result.point, result.range);
      return;
    case 'AddGoodsToHouses':
      addGoodsToHouses(pass, result.objectId, result.good, result.amount);
      return;
    case 'AddGoodsToAnyStock':
      addGoodsToAnyStock(pass, result.player, result.good, result.amount);
      return;
    case 'AddGoodsToVehicle':
      addGoodsToVehicles(pass, result.vehicleId, result.good, result.amount);
      return;
    case 'AddGoodsToMapArea':
      addGoodsToArea(pass, index, result);
      return;
    case 'RemoveGoodsFromMapArea':
      removeGoodsFromArea(pass, index, result);
      return;
    case 'AllowJob':
    case 'EnableJob':
    case 'AllowHouse':
    case 'EnableHouse':
    case 'AllowGood':
    case 'EnableGood':
      grantUnlock(pass, result);
      return;
    case 'SetDiplomacy':
      setScriptedStance(pass, index, result);
      return;
    case 'SetDiplomacyNotChangeableFlag':
      lockScriptedStance(pass, index, result);
      return;
    case 'SetPlayerLootless':
      setScriptedLootless(pass, index, result);
      return;
    case 'MissionWon':
    case 'MissionFailed':
      declareScriptedVerdict(pass, index, result);
      return;
    case 'ExploreArea':
      exploreScriptedArea(pass, index, result);
      return;
    case 'ExploreAreaFor':
      exploreScriptedAreaFor(pass, index, result);
      return;
    case 'LimitSight':
      limitScriptedSight(pass, index, result);
      return;
    case 'SetExternalFlag':
      setScriptedAiFlag(pass, index, result);
      return;
    case 'CreateTribute':
    case 'AddTributeGoods':
    case 'ClearTribute':
      scriptTribute(pass, index, result);
      return;
    case 'ShowButton':
    case 'HideButton':
    case 'LockButton':
    case 'UnlockButton':
      scriptButton(pass, index, result);
      return;
    case 'AskQuestion':
    case 'CloseQuestion':
      scriptQuestion(pass, index, result);
      return;
    case 'PlayCutscene':
      playScriptedCutscene(pass, index, result);
      return;
    case 'PlaySound':
      playScriptedSound(pass, index, result);
      return;
    case 'SetCameraPosition':
      moveScriptedCamera(pass, result);
      return;
    case 'FixCameraPosition':
      fixScriptedCamera(pass, index, result);
      return;
    case 'UnfixCameraPosition':
      unfixScriptedCamera(pass, index, result);
      return;
    case 'SelectHuman':
      selectScriptedHuman(pass, index, result);
      return;
    case 'SetHumanName':
      nameScriptedHuman(pass, index, result);
      return;
    case 'SetGuiMarker':
      setScriptedGuiMarker(pass, index, result);
      return;
    case 'SetImportLandscapeMarker':
      setScriptedImportMarker(pass, result);
      return;
    case 'SetMapAreaMarker':
    case 'SetMapAreaMarkerMagic':
    case 'SetMapAreaMarkerFire':
      setScriptedAreaMarkers(pass, result);
      return;
    case 'SetWeather':
      setScriptedWeather(pass, result);
      return;
    case 'SetDarkness':
      setScriptedDarkness(pass, index, result);
      return;
    case 'StartEarthQuake':
      startScriptedEarthquake(pass, result);
      return;
    case 'InfoClear':
    case 'InfoShowString':
    case 'InfoCountGoodsInArea':
    case 'InfoCountHousesInArea':
    case 'InfoCountHumenInArea':
    case 'InfoCountSoldiersInArea':
    case 'InfoCountAnimalsInArea':
    case 'ShowInfoCounter':
    case 'ShowInfoCountdown':
      scriptInfoLine(pass, index, result);
      return;
    default:
      reportUnhandled(pass, index, result);
  }
}
