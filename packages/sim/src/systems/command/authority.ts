import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { AiControl, aiControlEntity, colonyRuns, computerModuleRuns } from '../../components/ai/control.js';
import { seatOrdersRefused } from '../../components/match.js';
import { hasMissionBehaviour } from '../../components/missions/behaviour.js';
import { isValidPlayer, ownerOf, ownersCompatible } from '../../components/players/ownership.js';
import { playerPlacementTribes } from '../../components/players/placement.js';
import type {
  Command,
  CommandEnvelope,
  GroupMember,
  PlaceBuildingCommand,
  PlayerCommand,
  SeatEnvelope,
} from '../../core/commands/index.js';
import { COMMAND_ISSUER } from '../../core/commands/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { mapAiSoldierClaims } from '../ai-shared/military/ownership.js';
import { COMPUTER_PUBLISHED_COUNTERS } from '../computer-player/assistant-counters.js';
import { palisadeType } from '../palisades/index.js';

/**
 * The command the envelope applies, or undefined when its origin is not entitled to it. A rejected
 * command still lands in the replay log, so the same log replays to the same state. A seat's group order
 * keeps only the `members` the seat commands, so one held by a script, fallen, or not the seat's own
 * does not void the rest; the log keeps the order as issued, and a replay narrows it the same way.
 */
export function authorizedCommand(
  world: World,
  envelope: CommandEnvelope,
  terrain?: TerrainGraph,
): Command | undefined {
  if (!ownerFieldsValid(envelope.command)) return undefined;
  if (envelope.origin === 'setup' || envelope.origin === 'admin') return envelope.command;
  if (envelope.origin === 'ai' && !decisionStillAllowed(world, envelope)) return undefined;
  const command = envelope.command;
  const mapAi = envelope.origin === 'ai' && envelope.decisionSource === 'map-ai';
  if (!seatMayIssue(world, envelope.player, command, terrain, mapAi)) return undefined;
  const commanded = (e: Entity): boolean => seatCommandsUnit(world, envelope, e);
  // A crew and a hold are a player's own, never an ally's: the ordered vehicle and the carrier it is
  // loaded into must both be the seat's.
  if ('vehicle' in command && !commanded(command.vehicle)) return undefined;
  if ('carrier' in command && !commanded(command.carrier)) return undefined;
  if ('entity' in command) return commanded(command.entity) ? command : undefined;
  if (command.kind === 'unitActionGroup') {
    return keepMembers(
      command,
      (entity) =>
        authorizedCommand(
          world,
          {
            ...envelope,
            command: { ...command.action, entity },
          },
          terrain,
        ) !== undefined,
    );
  }
  if (command.kind === 'unitOrdersGroup') {
    return {
      ...command,
      members: command.members.flatMap(({ entity, actions }) => {
        const admitted = actions.filter(
          (action) =>
            authorizedCommand(
              world,
              {
                ...envelope,
                command: { ...action, entity },
              },
              terrain,
            ) !== undefined,
        );
        return admitted.length === 0 ? [] : [{ entity, actions: admitted }];
      }),
    };
  }
  if ('members' in command) return keepMembers(command, commanded);
  return command;
}

function keepMembers<C extends { readonly members: readonly GroupMember[] }>(
  command: C,
  keep: (e: Entity) => boolean,
): C {
  return { ...command, members: command.members.filter((member) => keep(member.entity)) };
}

/**
 * Whether a seat may order unit `e`: it must be the seat's own, since a neutral animal and an ally's
 * settler are both off limits and diplomacy stays a relationship between players rather than shared
 * control of their entities. A script may also put one of a seat's own units beyond the player's reach
 * while the seat's AI keeps commanding it (`MISSIONS.md`, behaviour bit 5).
 */
function seatCommandsUnit(world: World, envelope: SeatEnvelope, e: Entity): boolean {
  if (ownerOf(world, e) !== envelope.player) return false;
  if (
    envelope.origin === 'ai' &&
    (envelope.decisionSource === 'military' || envelope.decisionSource === 'settlement-defence') &&
    envelope.command.kind !== 'setRegeneration' &&
    mapAiSoldierClaims(world, envelope.player).has(e)
  )
    return false;
  return envelope.origin !== 'player' || !hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.NOT_CONTROLLABLE);
}

/** An entity is created with the owner the payload names, so an out-of-range slot must not reach the
 *  spawn: it would silently stand up a neutral entity nobody asked for. */
function ownerFieldsValid(command: Command): boolean {
  if ('owner' in command && command.owner !== undefined && !isValidPlayer(command.owner)) return false;
  return !('player' in command) || isValidPlayer(command.player);
}

function seatMayIssue(
  world: World,
  seat: number,
  command: PlayerCommand,
  terrain: TerrainGraph | undefined,
  mapAi: boolean,
): boolean {
  if (COMMAND_ISSUER[command.kind] !== 'seat') return false;
  if (seatOrdersRefused(world, seat)) return false;
  if (command.kind === 'placeBuilding' || command.kind === 'placePalisade') {
    if (hasAuthoredOptions(command, mapAi)) return false;
  }
  // Roads and walls stay the seat's declared nations, since a gate joins only segments of one tribe; the
  // placement handler holds a house to the nations the seat builds.
  if (command.kind === 'placePalisade' && !playerPlacementTribes(world, seat)?.includes(command.tribe)) {
    return false;
  }
  if (command.kind === 'placeRoadSite') {
    if (command.force !== undefined || command.laid !== undefined) return false;
    if (!playerPlacementTribes(world, seat)?.includes(command.tribe)) return false;
  }
  // A seat cuts a gate into its own finished run of posts; only a map stands one on open ground, and the
  // map AI where the seat's gate stood. A gate that is a piece of its own is ordered shut like any piece.
  if (
    command.kind === 'placePalisade' &&
    !mapAi &&
    terrain !== undefined &&
    isGateRow(terrain, command.gfxIndex)
  ) {
    return false;
  }
  if ('player' in command && command.player !== seat) return false;
  if ('owner' in command && command.owner !== seat) return false;

  // Even a neutral wall is off limits: a seat raises, opens and breaks only its own.
  if (
    command.kind === 'demolishPalisade' ||
    command.kind === 'convertPalisadeGate' ||
    command.kind === 'setPalisadeGateMode' ||
    command.kind === 'setPalisadeGate'
  ) {
    return ownerOf(world, command.palisade) === seat;
  }
  if (command.kind === 'cancelRoadSite') return ownerOf(world, command.roadSite) === seat;
  const asset = assetTargetOf(command);
  return asset === undefined || ownersCompatible(seat, ownerOf(world, asset));
}

function isGateRow(terrain: TerrainGraph, gfxIndex: number): boolean {
  const wall = palisadeType(terrain, gfxIndex)?.wall;
  return wall?.gate !== undefined && (wall.joints === undefined || wall.gate.open);
}

/** Only trusted origins may place finished buildings or supply authored placement options. The map AI
 *  waives the ground the map stood the seat's wall on. */
function hasAuthoredOptions(
  command: PlaceBuildingCommand | Extract<PlayerCommand, { kind: 'placePalisade' }>,
  mapAi: boolean,
): boolean {
  if (command.kind === 'placePalisade')
    return (
      command.underConstruction === false ||
      command.hitpoints !== undefined ||
      command.landscapeId !== undefined ||
      command.force !== undefined ||
      (command.waivedGround !== undefined && !mapAi)
    );
  return (
    command.underConstruction === false ||
    command.force !== undefined ||
    command.ignoreTechnology !== undefined ||
    command.fillStock !== undefined ||
    command.initialGoods !== undefined ||
    command.missionId !== undefined ||
    command.stage !== undefined ||
    command.conditionPct !== undefined ||
    command.hitpoints !== undefined ||
    command.noUpgrade !== undefined ||
    command.noStockLimit !== undefined
  );
}

/**
 * The world asset a seat command acts on besides its own unit. A neutral one is fair game to any seat,
 * matching the economy's `sameSide` pairing, which on a map with unowned scenery also lets any seat raze
 * it. `attackUnit.target` is deliberately not one of these - an attack names someone else's unit.
 */
function assetTargetOf(command: PlayerCommand): Entity | undefined {
  // A trade route names the other side's house on purpose: the exchange happens at it.
  if (command.kind === 'attachTradeHouse' || command.kind === 'detachTradeHouse') return undefined;
  if (command.kind === 'setTradeImport' || command.kind === 'setTradeImportLimits') return undefined;
  if ('building' in command) return command.building;
  if ('site' in command) return command.site;
  if ('house' in command) return command.house;
  if ('signpost' in command) return command.signpost;
  return undefined;
}

/** Queued planner decisions lose authority when their controller is disabled before application. */
function decisionStillAllowed(world: World, envelope: Extract<SeatEnvelope, { origin: 'ai' }>): boolean {
  const source = envelope.decisionSource;
  if (source === undefined) return true;
  const carrier = aiControlEntity(world, envelope.player);
  if (carrier === null) return false;
  const control = world.get(carrier, AiControl);
  if (source === 'map-ai') return control.mapAiEnabled;
  if (source === 'settlement-defence')
    return control.mapAiEnabled || computerModuleRuns(world, envelope.player, 'military');
  if (source === 'colony') return colonyRuns(world, envelope.player);
  if (!computerModuleRuns(world, envelope.player, source)) return false;
  const command = envelope.command;
  if (command.kind === 'setAssistantCounter') {
    const publication = COMPUTER_PUBLISHED_COUNTERS.find((entry) => entry.kinds.includes(command.counter));
    return (
      publication === undefined ||
      publication.modules.every((module) => computerModuleRuns(world, envelope.player, module))
    );
  }
  return true;
}
