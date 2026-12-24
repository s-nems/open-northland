import type { ChestKind, ScriptMusic } from '@open-northland/data';
import type { HighlightTarget } from '../components/missions/presentation.js';
import type { Paper } from '../components/players/papers.js';
import type { SettlerIdentity } from '../components/settler.js';
import type { Entity } from '../ecs/world.js';
import { type HalfCellNode, nodeOfPosition } from '../nav/halfcell.js';
import type { Fixed } from './fixed.js';

/**
 * Why a worker order seats nobody, by the first gate its best trade failed: the building offers none of
 * the order's trades or none open to this settler's class (`notOffered`), every slot is taken (`full`),
 * the player's technology does not open the trade or building yet (`locked`), or the settler lacks the
 * trade's `needforjob` experience (`experience`).
 */
export type WorkerRefusalReason = 'notOffered' | 'full' | 'locked' | 'experience';
/** How a script's ring of area markers looks: work flags, the magic circle or a ring of fire. */
export type AreaMarkerStyle = 'area' | 'magic' | 'fire';

/**
 * One-shot things that happened during a tick, exposed read-only on the snapshot for render and audio.
 * Never delivered by callback: a callback could mutate sim state and break determinism.
 */
export type SimEvent =
  | {
      readonly kind: 'technologyDiscovered';
      /** The settler whose qualification exposed the technology, matching the original user message. */
      readonly entity: Entity;
      readonly player: number;
      readonly tribe: number;
      readonly technology: 'job' | 'good' | 'house';
      readonly typeId: number;
    }
  | {
      readonly kind: 'buildingPlaced';
      readonly entity: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /** A vehicle stands on the map: a yard finished it, a script placed it, or a chest yielded it. */
      readonly kind: 'vehicleCreated';
      readonly entity: Entity;
      readonly vehicleType: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A vehicle left the map: its pool ran out, its seat lost, or a script removed it. Emitted before
       * the destroy; `ruins` are the footprint nodes the sim drew for the wreck decals, empty for a ship,
       * which leaves nothing.
       */
      readonly kind: 'vehicleDestroyed';
      readonly entity: Entity;
      readonly player: number | null;
      readonly vehicleType: number;
      readonly tribe: number;
      /** `script` is the silent removal; the other two are wrecks. */
      readonly cause: 'destroyed' | 'defeated' | 'script';
      readonly at?: HalfCellNode;
      readonly ruins: readonly HalfCellNode[];
    }
  | {
      /** A ship reached the shore it was ordered to dock at and lies moored there, its door on the
       *  mooring point `at`. */
      readonly kind: 'vehicleDocked';
      readonly entity: Entity;
      readonly player: number | null;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A vehicle's owner ordered it somewhere it cannot go: `noAnimal` for a cart still waiting on its
       * draught animal, `noCommander` while nobody commands it, `noPath` for a target off its continent
       * or unreachable, and for a dock point whose ring holds no node the ship
       * may lie at. The player's `vehicleNoAnimal` / `vehicleNoCommander` / `vehicleNoPath` notes.
       */
      readonly kind: 'vehicleMoveRefused';
      readonly entity: Entity;
      readonly player: number | null;
      readonly reason: 'noAnimal' | 'noCommander' | 'noPath';
    }
  | {
      /**
       * A crew order on a vehicle was refused: `noRoom` when no slot is free for a rider or a carried
       * vehicle's crew, `cannotAttach` when a carrier will not take the vehicle, `cannotNearShip` when a
       * carried vehicle cannot reach its carrier's door, `cannotLeave` when it may not leave a carrier at
       * sea or is a hauling cart riding with its puller, `noCarrier` when a wanted-amount order finds no carrier attached to serve it (the order
       * itself still applies). The player's `vehicleNoPassengerRoom`, `cannotAttachVehicle`,
       * `vehicleCannotNearShip`, `cannotLeaveVehicle` and `vehicleNoCarrier` notes about the vehicle.
       */
      readonly kind: 'vehicleCrewRefused';
      readonly entity: Entity;
      readonly player: number | null;
      readonly reason: 'noRoom' | 'cannotAttach' | 'cannotNearShip' | 'cannotLeave' | 'noCarrier';
    }
  | {
      /**
       * A settler's vehicle order was refused: `cannotEnter` when the vehicle will not take it or it is
       * asked aboard a ship lying at sea, `cannotLeave` when it may not step off a ship at sea. The
       * player's `cannotEnterVehicle` / `cannotLeaveVehicle` notes about the settler.
       */
      readonly kind: 'riderRefused';
      readonly entity: Entity;
      readonly player: number | null;
      readonly reason: 'cannotEnter' | 'cannotLeave';
    }
  | {
      /**
       * A worker order found no trade at `building` the settler may take. `jobType` is the trade the
       * refusal is about: of the order's trades, the one that passed the most gates; null for
       * `notOffered` and for a building whose type the tribe may not staff yet.
       */
      readonly kind: 'workerRefused';
      readonly entity: Entity;
      readonly building: Entity;
      readonly player: number | null;
      readonly reason: WorkerRefusalReason;
      readonly jobType: number | null;
    }
  | { readonly kind: 'buildingFinished'; readonly entity: Entity }
  | {
      /**
       * A player raised the alarm on one of its garrison buildings; lowering it again is silent.
       * `player` is the building's owner, so the bells ring for that player alone.
       */
      readonly kind: 'defenceAlarmRaised';
      readonly entity: Entity;
      readonly player: number;
    }
  | {
      readonly kind: 'buildingUpgraded';
      readonly entity: Entity;
      readonly level: number;
    }
  | { readonly kind: 'settlerBorn'; readonly entity: Entity }
  | {
      /** A child reached adulthood this tick and took its first grown-up trade. */
      readonly kind: 'settlerGrewUp';
      readonly entity: Entity;
    }
  | {
      /** A scout's explore order ran out of unseen ground it can walk to on its landmass. */
      readonly kind: 'explorationFinished';
      readonly entity: Entity;
    }
  | {
      /**
       * An enemy scout claimed an animal `victim` owned. Emitted before the AI systems run in the same
       * tick, so they read it off this tick's buffer; a wild claim emits nothing.
       */
      readonly kind: 'livestockStolen';
      readonly animal: Entity;
      readonly victim: number;
      readonly thief: Entity;
      readonly thiefPlayer: number;
      readonly at: HalfCellNode;
    }
  | {
      /** A barracks or school course granted this settler a new job or production qualification. */
      readonly kind: 'settlerTrained';
      readonly entity: Entity;
      /** The course that completed, so the UI can distinguish enlistment from school education. */
      readonly course: 'barracks' | 'school';
      readonly target: 'job' | 'good';
      readonly typeId: number;
    }
  | {
      /** A settler found no way: an ordered walk, a chase or its work lies past its signpost reach. */
      readonly kind: 'settlerLost';
      readonly entity: Entity;
    }
  | {
      /** A settler that must pray found no burning holy fire at home and no temple or headquarters of its
       *  own player in reach. */
      readonly kind: 'prayerSiteMissing';
      readonly entity: Entity;
    }
  | {
      /**
       * A workshop worker whose product is a vehicle found nowhere to raise its site: `notFound` when no
       * ring point of the work centre qualifies, `occupied` when a parked vehicle was the only objection.
       * The player's `vehicleSiteNotFound` / `vehicleSiteOccupied` notes.
       */
      readonly kind: 'vehicleSiteRefused';
      readonly entity: Entity;
      readonly reason: 'notFound' | 'occupied';
    }
  | {
      /** A marry order found nobody eligible to wed inside the issuer's allowed area. */
      readonly kind: 'marriageUnmatched';
      readonly entity: Entity;
    }
  | {
      /**
       * A family moved out of `home`: its furniture ran out or its owner forbade it, and the home's base
       * `homeSize` has no slot left for the family. `entity` is the family's head (its lower adult id, or the
       * child of a household with no adult), still alive and now homeless; `player` owns the home.
       */
      readonly kind: 'familyMovedOut';
      readonly entity: Entity;
      readonly home: Entity;
      readonly player: number | null;
    }
  | {
      /**
       * Two settlers became spouses this tick. `at` is the kiss node and `player` the couple's owner
       * (`null` for an unowned pair), for the marriage jingle (`DM_MUSIC_TYPE_JINGLE_MARRIAGE`,
       * `logicdefines.inc`), which rings for the owner alone.
       */
      readonly kind: 'settlersMarried';
      readonly a: Entity;
      readonly b: Entity;
      readonly player: number | null;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A combatant was reaped this tick. `player` and `at` are read before the destroy, since the entity
       * is gone by the snapshot; `player` is `null` for an unowned death such as wildlife.
       */
      readonly kind: 'settlerDied';
      readonly entity: Entity;
      readonly cause: string;
      readonly player: number | null;
      /** Set when the dead unit was a wild or livestock animal. */
      readonly animal?: boolean;
      /** Set when it died frozen solid. */
      readonly frozen?: true;
      readonly at?: HalfCellNode;
    }
  | {
      /**
       * A building came down this tick, razed in combat or demolished by its owner; both paths share the
       * one cue. `player` (`null` for an unowned structure), `at`, and `buildingType` are read before the
       * destroy.
       */
      readonly kind: 'buildingDestroyed';
      readonly entity: Entity;
      readonly player: number | null;
      readonly buildingType: number;
      /** The look it stood as, so the collapse draws the body that stood there - the entity is gone by
       *  the time the effect resolves its sprite. */
      readonly look: number;
      /** Build progress at destruction as a fixed-point fraction of ONE (65536 = finished), so an
       *  unfinished site collapses through its construction-stage body. */
      readonly built: number;
      /** Set when the building was a standing house re-opened as an upgrade site, whose `built` counts
       *  the upgrade alone: it still comes down as a whole house. */
      readonly upgrading?: boolean;
      readonly at?: HalfCellNode;
    }
  | { readonly kind: 'atomicCompleted'; readonly entity: Entity; readonly atomicId: number }
  | {
      /**
       * A running atomic crossed an authored sound frame of its animation (`event <frame> 34 <id>` in
       * `atomicanimations.ini`, `ATOMIC_ANIMATION_EVENT_TYPE_PLAY_SOUND_FX`), which lands on the visual
       * strike rather than at the swing end. `soundType` is that event's value: the sound bank's
       * `logicSoundType` id of the group to play (`soundfx.cif` "Hammer Wood" 1, "SocialTalk Male" 61).
       * A clip authoring no such frame is silent.
       */
      readonly kind: 'atomicSound';
      readonly entity: Entity;
      readonly soundType: number;
      /** The body the sound comes from when `entity` stands nowhere on the map: the warship a deck
       *  bowman draws on, whose clip sounds as if he played it there. */
      readonly from?: Entity;
      /** The clip plays a sip of a carried draught on the eat clip, so its authored cue is a meal's
       *  chewing that a sink may swap for a sip. */
      readonly sip?: true;
    }
  | {
      /**
       * A melee blow connected this tick; a swing that struck air emits nothing. `at` is the victim's
       * node, `weaponMainType` the striker's weapon class (1 fist / 2 spear / 3 sword / 6 bow /
       * 7 catapult, `WEAPON_MAIN_TYPE_*`) or `undefined` when the weapon
       * lists no class, and `structure` marks a blow that landed on a building rather than a body.
       * `soundType` is the sound bank's `logicSoundType` of the impact the weapon lists for the victim's
       * armor material (`soundtype_Hit`); a weapon listing none lands silently. A blow that does no damage
       * emits nothing. `attackerPlayer` is the striker's owner as the blow lands, absent for an unowned one.
       */
      readonly kind: 'combatHit';
      /** Wounding hitpoints after protection, capped to the living pool before instant healing. */
      readonly damage: number;
      readonly targetMaxHealth: number;
      /** The striker's critical hit came up for this blow. */
      readonly critical?: true;
      /** Identity at impact survives death and subsequent transformations. */
      readonly targetIdentity?: SettlerIdentity;
      /** The blow landed on a body frozen solid. */
      readonly frozen?: true;
      readonly attacker: Entity;
      readonly attackerPlayer?: number;
      readonly target: Entity;
      readonly weaponMainType?: number;
      readonly soundType?: number;
      readonly structure?: boolean;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A melee swing was loosed at the attacker's node by a body whose attack clip authors no sound of
       * its own, whether the swing connects or whiffs; a cued clip announces itself through `atomicSound`
       * instead. The impact is the separate `combatHit`, and ranged swings emit `projectileLaunched`.
       */
      readonly kind: 'combatSwing';
      readonly attacker: Entity;
      readonly at: HalfCellNode;
    }
  | {
      readonly kind: 'goodProduced';
      readonly building: Entity;
      readonly goodType: number;
      readonly amount: number;
    }
  | {
      /**
       * A tree was chopped down this tick: the standing `node` was destroyed and replaced at `at` by a
       * `trunk` ground drop holding the whole `amount` of `goodType`, plus a `stump` decor.
       */
      readonly kind: 'resourceFelled';
      readonly node: Entity;
      readonly trunk: Entity;
      readonly stump: Entity;
      readonly goodType: number;
      readonly amount: number;
      readonly at: HalfCellNode;
      /** The felled node's `Resource.gfxIndex`, the presentation tag of the tree it was. */
      readonly gfxIndex?: number;
    }
  | {
      /**
       * A ranged weapon loosed a projectile at `target` from `at` (`munitionType`: 1 arrow / 2 rock).
       * `projectile` is the entity now in flight. A siege shot aimed at a map point names no `target`.
       */
      readonly kind: 'projectileLaunched';
      readonly projectile: Entity;
      readonly shooter: Entity;
      readonly target?: Entity;
      readonly munitionType: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A siege shot came down at `at`, once per shot whatever it struck. `smokeTicks` is the longest the
       * smoke its landing raises lingers, absent for a weapon that raises none.
       */
      readonly kind: 'groundBurst';
      readonly projectile: Entity;
      readonly munitionType: number;
      readonly smokeTicks?: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A projectile reached `target` at `at` and dealt its damage; the projectile entity is destroyed
       * the same tick. `structure` marks a shot that struck a building rather than a body, and
       * `soundType` names the impact as on `combatHit`. A projectile whose target died mid-flight expires
       * silently. `shooterPlayer` is the side that loosed it, absent for an unowned one, which outlives a
       * shooter reaped mid-flight; `collateral` marks a blow on a side not at war with that one, its own
       * included.
       */
      readonly kind: 'projectileHit';
      /** Wounding hitpoints, pool size and critical mark, with the same semantics as combatHit. */
      readonly damage: number;
      readonly targetMaxHealth: number;
      readonly critical?: true;
      /** Identity at impact survives death and subsequent transformations. */
      readonly targetIdentity?: SettlerIdentity;
      /** The blow landed on a body frozen solid. */
      readonly frozen?: true;
      readonly projectile: Entity;
      readonly shooter: Entity;
      readonly shooterPlayer?: number;
      readonly collateral?: boolean;
      readonly target: Entity;
      readonly munitionType: number;
      readonly soundType?: number;
      readonly structure?: boolean;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * The weapon `target` fights with blocked an arrow at `at`: no damage, nothing for the shooter, and
       * no `projectileHit` or `projectileMissed` for it. `soundType` is the block's logic sound type, the
       * weapon's `soundtype_ArrowBlock`; `shooterPlayer` as on `projectileHit`.
       */
      readonly kind: 'arrowBlocked';
      readonly projectile: Entity;
      readonly shooter: Entity;
      readonly shooterPlayer?: number;
      readonly target: Entity;
      readonly munitionType: number;
      readonly soundType: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A shot reached its frozen aim point `at` without striking anything and is destroyed the same
       * tick. `missSounds` is the weapon's `soundtype_NoHit` table, the thud's `logicSoundType` per
       * ground logic type (1 water, 2 land, ...); the consumer picks the ground's entry, since the sim
       * navigates terrain classes and never sees the landscape under a node. Empty for a weapon listing none.
       */
      readonly kind: 'projectileMissed';
      readonly projectile: Entity;
      readonly shooter: Entity;
      readonly munitionType: number;
      readonly missSounds: Readonly<Record<string, number>>;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A resource node was exhausted or cleared and removed this tick: a mined deposit whose last unit
       * was chipped off, a direct-pickup node after its single harvest, or a young tree a siege stone or a
       * building plot cleared. Unlike `resourceFelled` it leaves nothing standing behind.
       */
      readonly kind: 'resourceDepleted';
      readonly node: Entity;
      readonly goodType: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * One unit was chipped off a still-standing mine deposit; the node survives, and removal of its
       * last unit emits `resourceDepleted` instead. Fires on the first working of a virgin node too.
       */
      readonly kind: 'resourceMined';
      readonly node: Entity;
      readonly goodType: number;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A forager picked a berry bush's fruit this tick to eat it, so the bush flips ripe to bare and
       * starts regrowing. Fires on the first working of a virgin bush too.
       */
      readonly kind: 'berryForaged';
      readonly bush: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /** A growing tree `node` reached its next valency this tick. */
      readonly kind: 'treeGrew';
      readonly node: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /** A wild berry `bush` grew a stage this tick: naked to flowering, or flowering to fruit. */
      readonly kind: 'berryBushGrew';
      readonly bush: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /**
       * A wild berry bush was razed this tick, by a building placed over it or the debug eraser. Unlike
       * `berryForaged` the bush entity is gone by the snapshot.
       */
      readonly kind: 'berryBushRazed';
      readonly bush: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /** A road or wall was ordered or a signpost erected over `nodes` this tick, destroying the
       *  walk-through `razed` there; the static layer drops their sprites and the map's scenery anchored on
       *  those nodes. */
      readonly kind: 'groundCleared';
      readonly nodes: readonly HalfCellNode[];
      readonly razed: readonly Entity[];
    }
  | {
      /** A settler took one sip of a carried draught where it stands: mead, a potion, or an amulet's
       *  top-up of its need. */
      readonly kind: 'draughtDrunk';
      readonly entity: Entity;
      readonly goodType: number;
    }
  | {
      /** A settler opened `chest` this tick and its contents were handed out. The original transitions
       *  its logic to `void` while retaining the paired open-chest graphics record. */
      readonly kind: 'chestOpened';
      readonly chest: Entity;
      readonly chestKind: ChestKind;
      readonly player: number;
      readonly at: HalfCellNode;
    }
  | {
      /** `paper` entered `player`'s papers list this tick, out of `chest` at `at` (the original's
       *  "a new object has been found" message). */
      readonly kind: 'paperFound';
      readonly player: number;
      readonly paper: Paper;
      readonly chest: Entity;
      readonly at: HalfCellNode;
    }
  | {
      /** A player posted trade offer `offer` at its house `house`. `player` is the recipient of the
       *  notice (a mutual friend); `from` is the posting seat. */
      readonly kind: 'tradeOfferPosted';
      readonly player: number;
      readonly from: number;
      readonly house: Entity;
      readonly offer: number;
    }
  | {
      /**
       * The player lost this tick: the MatchSystem found the participant without a living adult man, after
       * which its commands are refused, or the map's script fired `MissionFailed` for it, or its duel ended
       * without its win, which both leave its commands alone. The match rule emits it once per player; a
       * script emits it each time it fires.
       */
      readonly kind: 'playerDefeated';
      readonly player: number;
      /** Script announcement before a multiplayer goal table decides the seat. */
      readonly scripted?: true;
      /** The goal table confirmed a verdict whose local notification already played. */
      readonly notificationAlreadySent?: true;
    }
  | {
      /** The player won this tick: every seat still standing is a mutual friend of the others (once per
       *  winner, all in the same tick), the map's script fired `MissionWon` for it, or its duel opponent
       *  lost. */
      readonly kind: 'playerWon';
      readonly player: number;
      /** Script announcement before a multiplayer goal table decides the seat. */
      readonly scripted?: true;
      /** The goal table confirmed a verdict whose local notification already played. */
      readonly notificationAlreadySent?: true;
    }
  | {
      /** The player gave the match up this tick; its `playerDefeated` follows at once, or on the next
       *  check of a multiplayer goal table. */
      readonly kind: 'playerSurrendered';
      readonly player: number;
    }
  | {
      /** `owner` opened storehouse `entity` to its ally `other` (`shared`), or the store closed to them:
       *  by the owner's order, or because the friendship ended or the store changed hands. */
      readonly kind: 'storeSharingChanged';
      readonly entity: Entity;
      readonly owner: number;
      readonly other: number;
      readonly shared: boolean;
    }
  | {
      /** The lobby peace (`PeaceRules`) ends in `minutesLeft` minutes of match time; one event per notice. */
      readonly kind: 'peaceEnding';
      readonly minutesLeft: number;
    }
  | {
      /** The lobby peace ended this tick: its members may harm each other again. */
      readonly kind: 'peaceEnded';
    }
  | {
      /** The lobby peace refused a person's order of `player`'s to walk or drive to node `(x, y)`, or to
       *  build there, by a peace partner's settlement. Once per player per command pass, however many
       *  orders it held back. */
      readonly kind: 'peaceRefused';
      readonly player: number;
      readonly x: number;
      readonly y: number;
      readonly what: 'walk' | 'build';
    }
  | {
      /**
       * The map script reached a goal or result opcode this build has no evaluator for. A goal's answer
       * is unknown, so the mission fires only when its known goals decide its rule either way; a result
       * does nothing. Emitted once per mission and opcode, as a diagnostic for the app's log rather
       * than a per-pass stream.
       */
      readonly kind: 'missionUnsupported';
      /** The mission's index in the map's script. */
      readonly mission: number;
      readonly opcode: string;
    }
  | {
      /**
       * A result this build does run could not act on the world - a `SetHouse` with no buildable spot
       * in reach. Emitted once per mission and opcode like the unsupported report above, and kept
       * apart from it because the cause is the map's data, not a missing evaluator.
       */
      readonly kind: 'missionResultFailed';
      readonly mission: number;
      readonly opcode: string;
    }
  | {
      /**
       * A handover delivered `count` things of a re-tribed seat's authored people into that seat, which
       * the world build should already have moved to the chosen people; they took it now. A house the
       * build keeps too (a type the chosen people do not draw or stand on other footprint cells) is not
       * counted. Emitted per line that moved any.
       */
      readonly kind: 'missionSeatTribeCorrected';
      readonly mission: number;
      readonly opcode: string;
      readonly count: number;
    }
  | { readonly kind: 'missionLandscapeResourceRemoved'; readonly entity: Entity }
  | { readonly kind: 'missionLandscapeChanged' }
  | { readonly kind: 'missionVertexColor' }
  | {
      /** An `Exit` result fired: the script asks to leave the map. The simulation itself does nothing. */
      readonly kind: 'missionExit';
      readonly mission: number;
    }
  | {
      /** A newly granted authored map; the host namespaces it by the current campaign pack. */
      readonly kind: 'missionCampaignUnlock';
      readonly campaignId: number;
      readonly mapId: number;
    }
  | {
      /** End the mission with this campaign-local movie sequence. Retained in MissionCampaign. */
      readonly kind: 'missionVideo';
      readonly sequence: number;
    }
  | {
      /**
       * A `PlayCutscene` result fired: the mission window of `seat` (null for every seat) opens on
       * briefing page `page`. With `replay` the page is also the one the window opens on later, which
       * `MissionBriefing` records.
       */
      readonly kind: 'missionCutscene';
      readonly mission: number;
      readonly page: number;
      readonly replay: boolean;
      readonly seat: number | null;
    }
  | {
      /** A `PlaySound` result: `sound` plays for `seat` (null for every seat) at `at`, or alike
       *  everywhere for null. */
      readonly kind: 'missionSound';
      readonly sound: ScriptSound;
      readonly seat: number | null;
      readonly at: HalfCellNode | null;
    }
  | {
      /** A `PlayMusic` result: `seat` (null for every seat) hears `music` from now on. */
      readonly kind: 'missionMusic';
      readonly seat: number | null;
      readonly music: ScriptMusic;
    }
  | {
      /** A `PlayMusic` result played once: `seat` (null for every seat) hears `music` one pass, then the
       *  music it heard before. */
      readonly kind: 'missionMusicOnce';
      readonly seat: number | null;
      readonly music: ScriptMusic;
    }
  | {
      /** A `PlayVideo` result: `seat` (null for every seat) sees the map's film `film`, by its place
       *  among the map's films. It ended the mission pass, as a cutscene does. */
      readonly kind: 'missionFilm';
      readonly film: number;
      readonly seat: number | null;
    }
  | {
      /** A `SetCameraPosition` result: the view moves to `point`. */
      readonly kind: 'missionCamera';
      readonly point: HalfCellNode;
    }
  | {
      /** A `FixCameraPosition` or `UnfixCameraPosition` result, or a timed hold that ran out at a pass:
       *  every seat's camera holds as they stand now, in the order the sim keeps them. */
      readonly kind: 'missionCameraHolds';
      readonly holds: readonly ScriptCameraHold[];
    }
  | {
      /** A `SelectHuman` result: the view follows `entity`, and with `select` (id 0) also selects it. */
      readonly kind: 'missionSelectHuman';
      readonly entity: Entity;
      readonly select: boolean;
    }
  | {
      /** A `SetGuiMarker` result: marker slot `marker` (0 to 9) moves to `point`, or clears when
       *  `placed` is false, which is the origin point the script writes for "none". */
      readonly kind: 'missionGuiMarker';
      readonly marker: number;
      readonly point: HalfCellNode;
      readonly placed: boolean;
    }
  | {
      /** A `SetMapAreaMarker` or one of its variants: markers of that style on `points` are placed
       *  or, with `placed` false, taken away. */
      readonly kind: 'missionAreaMarkers';
      readonly style: AreaMarkerStyle;
      readonly points: readonly HalfCellNode[];
      readonly placed: boolean;
    }
  | {
      /** A `SetImportLandscapeMarker` result: the import marker on `point` is placed or taken away. */
      readonly kind: 'missionImportMarker';
      readonly point: HalfCellNode;
      readonly placed: boolean;
    }
  | {
      /**
       * A `SetWeather` result or a map `[misc_weather]` rectangle: the weather over the rectangle from
       * `min` to `max` at `density`, the original's 0 to 10000 scale where 0 clears it. Sand comes only
       * from the map.
       */
      readonly kind: 'missionWeather';
      readonly weather: 'rain' | 'snow' | 'sand';
      readonly min: HalfCellNode;
      readonly max: HalfCellNode;
      readonly density: number;
    }
  | {
      /** A `SetDarkness` result: the whole world's light falls toward a night, `darknessPct` of the way
       *  to a full one, for every seat; 0 lifts it. */
      readonly kind: 'missionDarkness';
      readonly darknessPct: number;
    }
  | {
      /** A `StartEarthQuake` result: the view shakes for `seconds`. */
      readonly kind: 'missionEarthquake';
      readonly seconds: number;
    }
  | {
      readonly kind: 'missionSubMission';
      readonly transition: SubMissionTransition;
    }
  | {
      /** A `ShowNotice` result: a centre-screen notice for `seat`, or every seat for null. */
      readonly kind: 'missionNotice';
      readonly seat: number | null;
      readonly notice: MapNotice;
    }
  | {
      /** A `HighlightControl`, `HighlightBuilding` or `HighlightHumans` result: `target` is highlighted
       *  for `seat`, or every seat for null, with the map string `text` in its bubble, null for none.
       *  Retained until cleared. */
      readonly kind: 'missionHighlight';
      readonly seat: number | null;
      readonly target: HighlightTarget;
      readonly text: number | null;
    }
  | {
      /** The buttons `seat` holds changed, or every seat's for null: a rule showed, hid or locked one,
       *  or the seat pressed one. It only tells a reader to read the list again. */
      readonly kind: 'missionButtons';
      readonly seat: number | null;
    }
  | {
      /** The questions `seat` has open changed, or every seat's for null: a rule asked one or the seat
       *  answered. It only tells a reader to read the list again. */
      readonly kind: 'missionQuestions';
      readonly seat: number | null;
    }
  | {
      /** A `ClearHighlights` result: the highlights set for `seat` go, or every highlight for null. */
      readonly kind: 'missionHighlightsCleared';
      readonly seat: number | null;
    };

/** A pass's pending map change: into a campaign's sub map, or back to the parent from mission `mission`. */
export type SubMissionTransition =
  | {
      readonly kind: 'start';
      readonly campaignId: number;
      readonly mapId: number;
      readonly mission: number;
    }
  | { readonly kind: 'end'; readonly mission: number };

export type SimEventKind = SimEvent['kind'];

/** A centre-screen notice in the map's own words: a title and an optional second line, as ids of the
 *  map's string table. */
export interface MapNotice {
  readonly title: number;
  readonly detail?: number;
}

/** Mint a positioned event's `at` from a fixed-point Position: the nearest half-cell node it reads. */
export function eventAt(x: Fixed, y: Fixed): HalfCellNode {
  return nodeOfPosition(x, y);
}

/** The half-cell node an event locates at, or `null` for one that locates by its emitter entity instead. */
export function eventNode(ev: SimEvent): HalfCellNode | null {
  return 'at' in ev && ev.at !== undefined ? ev.at : null;
}

/** What a script's sound line plays: the sound bank group with this `logicSoundType` id, or the map's
 *  recording by its place among the map's recordings. */
export type ScriptSound =
  | { readonly kind: 'bank'; readonly soundType: number }
  | { readonly kind: 'recording'; readonly recording: number };

/** Where a script holds a seat's view, which the player cannot move or zoom, until the first pass at
 *  or after tick `untilTick`, or until another line gives it back for null. */
export interface ScriptCameraFix {
  readonly point: HalfCellNode;
  readonly untilTick: number | null;
}

/** A script's hold on one seat's view, or on every seat's for null; a seat's own entry with `fix` null
 *  gives that seat back the view every seat's hold keeps. */
export interface ScriptCameraHold {
  readonly seat: number | null;
  readonly fix: ScriptCameraFix | null;
}

/** A deterministic per-tick event buffer, cleared at tick start. */
export class EventBuffer {
  private events: SimEvent[] = [];

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  current(): readonly SimEvent[] {
    return this.events;
  }

  clear(): void {
    this.events = [];
  }
}
