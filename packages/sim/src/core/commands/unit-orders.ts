import type { EquipCategory, HomeQualityEffect } from '@open-northland/data';
import type { NeedKind } from '../../components/needs.js';
import type { VehicleAttackTarget, VehicleStance } from '../../components/vehicle.js';
import type { Entity } from '../../ecs/world.js';
import type { Command } from './index.js';

/** The sexes a `makeChild` order may ask for. */
export const CHILD_SEXES = ['female', 'male'] as const;

/**
 * One unit of a group order. Every group order names its units in `members`, which the authority
 * gate narrows to the ones the issuing seat commands.
 */
export interface GroupMember {
  readonly entity: Entity;
}

/** One member of an `assignWorkerGroup` order, with the job list a lone `assignWorker` would carry. */
export interface GroupWorker extends GroupMember {
  readonly jobPriority: readonly number[];
}

/** Maximum units in one atomic selection order, independently of transport byte limits. */
export const MAX_UNIT_ORDER_MEMBERS = 4096;

/** Each formation slot is assigned by the issuing client and replayed unchanged by every peer. */
export interface GroupDestination extends GroupMember {
  readonly x: number;
  readonly y: number;
}

/** Immediate per-settler actions sharing no target outside the selected group. */
export type UnitSelfAction =
  | { readonly kind: 'orderNeed'; readonly need: NeedKind; readonly queued?: boolean }
  | { readonly kind: 'cancelTraining' }
  | { readonly kind: 'detachFromVehicle' }
  | { readonly kind: 'unassignBuilder' }
  | { readonly kind: 'unassignWorker' }
  | { readonly kind: 'unassignHouse' }
  | { readonly kind: 'marry' }
  | { readonly kind: 'explore'; readonly queued?: boolean }
  | { readonly kind: 'makeChild'; readonly child: (typeof CHILD_SEXES)[number] };

/** Existing selection actions carried together without changing their individual handlers. */
export type UnitSelectionAction =
  | UnitSelfAction
  | { readonly kind: 'openChest'; readonly chest: Entity; readonly queued?: boolean }
  | { readonly kind: 'claimAnimal'; readonly animal: Entity; readonly queued?: boolean }
  | {
      readonly kind: 'equipGood';
      readonly group: EquipCategory;
      readonly slot: number;
      readonly goodType: number;
      readonly skipReturn?: boolean;
      readonly queued?: boolean;
    }
  | { readonly kind: 'unequipGood'; readonly group: EquipCategory; readonly slot: number }
  | { readonly kind: 'setJob'; readonly jobType: number; readonly goods?: readonly number[] }
  | { readonly kind: 'assignBuilder'; readonly site: Entity; readonly queued?: boolean }
  | { readonly kind: 'trainSoldier'; readonly house: Entity; readonly queued?: boolean }
  | { readonly kind: 'orderCoinDrill'; readonly house: Entity }
  | {
      readonly kind: 'learn';
      readonly house: Entity;
      readonly target: 'job' | 'good';
      readonly typeId: number;
    }
  | { readonly kind: 'setWorkFlag'; readonly x: number; readonly y: number }
  | { readonly kind: 'setGatherGood'; readonly goodType: number | null }
  | { readonly kind: 'attachTradeHouse'; readonly house: Entity }
  | { readonly kind: 'detachTradeHouse'; readonly house: Entity }
  | { readonly kind: 'attachToVehicle'; readonly vehicle: Entity; readonly queued?: boolean };

export type UnitSelectionCommand = UnitSelectionAction & { readonly entity: Entity };

/** A flag-and-filter or release-and-flag gesture uses two actions in the original order. */
export const MAX_UNIT_MEMBER_ACTIONS = 2;

export interface GroupActions extends GroupMember {
  readonly actions: readonly UnitSelectionAction[];
}

/** Commands that direct existing settlers and their work. Coordinates are half-cell nodes. */
export type UnitOrderCommand =
  | {
      readonly kind: 'setVehicleStanceGroup';
      readonly members: readonly GroupMember[];
      readonly stance: VehicleStance;
    }
  | {
      readonly kind: 'moveVehicleGroup';
      readonly members: readonly GroupDestination[];
      readonly attackMove?: boolean;
      /** Shift lines each drive up behind its vehicle's current order (`VehicleOrderQueue`). */
      readonly queued?: boolean;
    }
  | {
      readonly kind: 'attackWithVehicleGroup';
      readonly members: readonly GroupMember[];
      readonly target: VehicleAttackTarget;
      readonly queued?: boolean;
    }
  | {
      readonly kind: 'unitActionGroup';
      readonly members: readonly GroupMember[];
      readonly action: UnitSelectionAction;
    }
  | {
      readonly kind: 'unitOrdersGroup';
      readonly members: readonly GroupActions[];
    }
  | {
      /** One selection click, applied to every authorized member in the same tick. */
      readonly kind: 'moveUnitGroup';
      readonly members: readonly GroupDestination[];
      /** Shift preserves each member's intentional waypoint queue. */
      readonly queued?: boolean;
    }
  | {
      readonly kind: 'attackMoveUnitGroup';
      readonly members: readonly GroupDestination[];
      readonly queued?: boolean;
    }
  | {
      readonly kind: 'attackUnitGroup';
      readonly members: readonly GroupMember[];
      readonly target: Entity;
      readonly queued?: boolean;
      /** As `attackUnit`'s, for every member. */
      readonly assault?: boolean;
    }
  | {
      readonly kind: 'setStanceGroup';
      readonly members: readonly GroupMember[];
      readonly mode: number;
    }
  | {
      readonly kind: 'setRegenerationGroup';
      readonly members: readonly GroupMember[];
      readonly enabled: boolean;
    }
  | {
      /**
       * Walk one owned settler to (x,y). The economy AI reclaims the unit on arrival, and a tower
       * garrison is released from its post.
       */
      readonly kind: 'moveUnit';
      readonly entity: Entity;
      readonly x: number;
      readonly y: number;
      /** Wait behind the settler's current order instead of replacing it (`OrderQueue`). */
      readonly queued?: boolean;
    }
  | {
      /**
       * Walk one owned settler to (x,y) fighting what it meets on the way - the original's "Attack
       * Position" (`misclogic/48`, armed by the `misc/31` "Select attack position" prompt).
       * Approximation: the original's en-route behaviour is unobserved.
       */
      readonly kind: 'attackMoveUnit';
      readonly entity: Entity;
      readonly x: number;
      readonly y: number;
      /** As `moveUnit`'s. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Send one owned settler to open `chest`: it walks to the chest's work cell and plays the open-chest
       * atomic, whose effect hands the contents out - goods on the ground beside the chest, papers into
       * the owner's list, units at the chest. A wooden chest takes any adult, a magical one a druid or
       * hero; a chest gone or an ineligible settler orders nothing.
       */
      readonly kind: 'openChest';
      readonly entity: Entity;
      readonly chest: Entity;
      /** As `moveUnit`'s; the chest is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Send one owned scout after `animal`, a livestock creature its player may claim: the scout follows
       * it as it moves until the capture pass makes it the player's. A non-scout, or an animal already
       * the player's or not claimable, orders nothing.
       */
      readonly kind: 'claimAnimal';
      readonly entity: Entity;
      readonly animal: Entity;
      /** As `moveUnit`'s; the animal is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Change one owned settler's trade, resetting it to an unposted idle worker of that trade. The
       * civilian job (`jobtypes.ini` 6) is an ordinary assignable record no workplace employs.
       */
      readonly kind: 'setJob';
      readonly entity: Entity;
      readonly jobType: number;
      /** The new trade's goods to make or gather, applied as `setProductionGoods` once the trade is
       *  taken up; an empty list frees every good. Absent leaves the counters as the change finds them. */
      readonly goods?: readonly number[];
    }
  | {
      /**
       * Focus one owned combatant on `target`, an enemy unit, building or vehicle, until the target
       * dies, overriding sight-radius auto-engagement. Hostility is re-validated each tick by the
       * CombatSystem, not at issue.
       */
      readonly kind: 'attackUnit';
      readonly entity: Entity;
      readonly target: Entity;
      /** As `moveUnit`'s; the queue moves on once the order lapses with its target. */
      readonly queued?: boolean;
      /** An assault instead of a focus: on a target below the first combat tier, the combatant also
       *  answers the first-tier enemies in its look and a striker that outranks the target, then takes the
       *  target up again (`conflict/targeting.ts`). Sent by the computer's sieges, raids and leashed
       *  defence, and by an attack-move pressed on game. */
      readonly assault?: boolean;
    }
  | {
      /**
       * Set one owned siege vehicle's stance (the original's 1 attack / 2 defence / 3 hold buttons):
       * `hold` fires only inside its weapon band around where it stands and never moves, `defence`
       * chases within a leash of that spot, `attack` scans around wherever it is. Setting a stance
       * re-anchors the guard position on the vehicle's current node.
       */
      readonly kind: 'setVehicleStance';
      readonly vehicle: Entity;
      readonly stance: VehicleStance;
    }
  | {
      /**
       * Aim one owned siege vehicle at `target`: an enemy unit, house or vehicle it keeps after (the
       * original's `h`, `i`, `k`), or a map point it batters (`l`). Outside the `hold` stance the
       * vehicle backs off, closes in or repositions as its weapon band demands; holding, it fires only
       * on a target already inside the band and lets any other go. A drive under way stops at its next
       * node, unless it already chases this target. The order lapses when the target is gone. Refused
       * with `vehicleMoveRefused`: `noCommander` while nobody commands it, `noPath` when no firing node
       * reaches the target.
       */
      readonly kind: 'attackWithVehicle';
      readonly vehicle: Entity;
      readonly target: VehicleAttackTarget;
      /** As `moveVehicle`'s; a map point is battered for good, so the queue moves on at once. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Set one owned unit's military stance - the original's per-unit `MILITARY_MODE`. `DEFEND` and
       * `IGNORE` capture the unit's current tile as its anchor; an explicit `attackUnit` order overrides
       * the mode.
       */
      readonly kind: 'setStance';
      readonly entity: Entity;
      /** The target {@link import('../../systems/readviews/stances.js').MILITARY_MODE} id (0..4). */
      readonly mode: number;
    }
  | {
      /**
       * Employ one owned settler at `building`: bind it to that workplace and set its `jobType` to the
       * open worker slot it qualifies for. The only way a settler becomes employed. A workplace beyond
       * the settler's signpost reach still binds; the settler stands lost until the network reaches it.
       * Refused with `workerRefused` when the building has no trade for the settler.
       */
      readonly kind: 'assignWorker';
      readonly entity: Entity;
      readonly building: Entity;
      /** Ordered candidate worker jobs to try (highest preference first); the first one open for this
       *  settler wins. Entries only filter candidates - each still passes the sim's staffing gate. */
      readonly jobPriority: readonly number[];
    }
  | {
      /**
       * Employ a group of owned settlers at `building`, nearest the building first: the unemployed
       * members while there are any, otherwise the members employed elsewhere. Every member is tried as
       * its own `assignWorker`, so the building's staffing gate decides who still fits. Authored group
       * order.
       */
      readonly kind: 'assignWorkerGroup';
      readonly building: Entity;
      readonly members: readonly GroupWorker[];
    }
  | {
      /**
       * Send one owned settler to answer `need` now, whatever its bar reads - the original's eat, sleep,
       * talk and pray buttons. The drive ladder runs that need's rung as if it were pressing until the
       * answering atomic lands, and the order outranks a prohibited regeneration.
       */
      readonly kind: 'orderNeed';
      readonly entity: Entity;
      readonly need: NeedKind;
      /** As `moveUnit`'s; the queue moves on once the need is answered, or at once when nothing answers
       *  it. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Allow or prohibit one owned soldier's regeneration. A soldier that may not regenerate answers a
       * need only from what it carries and never walks off to food, a bed, or a temple; an explicit
       * `orderNeed` still moves it. Every settler starts allowed, and a trade change restores that.
       */
      readonly kind: 'setRegeneration';
      readonly entity: Entity;
      readonly enabled: boolean;
    }
  | {
      /**
       * Unpin one owned builder from the site an `assignBuilder` order bound it to - the original's
       * "Remove Building Site". The builder keeps its trade and any workplace, and falls back to the
       * nearest-site pick.
       */
      readonly kind: 'unassignBuilder';
      readonly entity: Entity;
    }
  | {
      /**
       * Call off one owned settler's barracks drill - the original's "Remove Learning Place". The drill
       * already served is lost, since nothing banks a part-finished course.
       */
      readonly kind: 'cancelTraining';
      readonly entity: Entity;
    }
  | {
      /**
       * Drive one owned vehicle to (x,y), the original's `e` order: the target snaps to the nearest node
       * the vehicle may stand on within `VEHICLE_TARGET_SNAP_RADIUS`, on the vehicle's own continent, however
       * far away. A carried vehicle first leaves its carrier, which must be moored.
       * Refused with a `vehicleMoveRefused` event while nobody commands it or
       * when nothing leads there. `attackMove` makes a siege vehicle's drive a march: it fights the
       * enemies it meets on the way in the attack stance, then drives on (an addition: the original's
       * goto never scans while it drives). A vehicle shooting at a unit or house finishes that fight first.
       */
      readonly kind: 'moveVehicle';
      readonly vehicle: Entity;
      readonly x: number;
      readonly y: number;
      readonly attackMove?: boolean;
      /** Wait behind the vehicle's current order instead of replacing it (`VehicleOrderQueue`). */
      readonly queued?: boolean;
    }
  | {
      /**
       * Dock one owned ship at the shore point (x,y), the original's `g` order: the ship boards its crew
       * first, sails to a node of its own water body on the hexagon ring of its door distance around
       * the point, and lies moored there with the point as its door. Refused with a
       * `vehicleMoveRefused` event while nobody commands it or when no ring node takes it; ignored for
       * a vehicle that is not a ship.
       */
      readonly kind: 'dockVehicle';
      readonly vehicle: Entity;
      readonly x: number;
      readonly y: number;
      /** The ring node to lie at, tried before the others: a fleet told to dock along one shore names
       *  a node per ship so the hulls lie apart. Absent, the ring order alone decides. */
      readonly dock?: { readonly x: number; readonly y: number };
      /** As `moveVehicle`'s; the shore point is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /** Stop one owned vehicle's drive on the node it is crossing, the original's `p` order; its task
       *  then reads `interrupted` until the next order. */
      readonly kind: 'stopVehicle';
      readonly vehicle: Entity;
    }
  | {
      /**
       * Attach one owned settler to one owned `vehicle` as its crew (the original's attach order):
       * the commander slot first, then a free ordinary slot, with no distance check. Refused with a
       * `riderRefused` event when the type's `passengerJobs` exclude the settler's trade and with
       * `vehicleCrewRefused` when every slot is taken. The settler leaves its workplace, drops its fight
       * and walks to the vehicle's door; attaching to another vehicle detaches first. Named addition: a
       * carrier posted at a workplace, given a free cart nobody crews, keeps its post and takes the cart
       * as its hauling cart at the door instead (`HaulingCart`), lifting up to the cart's hold a trip
       * from then on; `detachFromVehicle` sets the cart down beside it.
       */
      readonly kind: 'attachToVehicle';
      readonly entity: Entity;
      readonly vehicle: Entity;
      /** As `moveUnit`'s; the seat is judged when the order starts, and a rider's queue lapses. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Attach a group of owned settlers to one owned `vehicle`, nearest its door first: the members
       * riding no vehicle while there are any, otherwise the members riding another one. Each member the
       * vehicle still admits is tried as its own `attachToVehicle`; a member it does not admit, the surplus
       * of a full vehicle above all, is left alone without a refusal note. Authored group order, as
       * `assignWorkerGroup`.
       */
      readonly kind: 'attachToVehicleGroup';
      readonly vehicle: Entity;
      readonly members: readonly GroupMember[];
    }
  | {
      /**
       * Free one owned settler from its vehicle: a rider aboard steps onto the door node, one still
       * walking is released where it stands, and a departing commander promotes the first ordinary
       * passenger. Refused with `riderRefused` aboard a ship that is not moored. A carrier's hauling
       * cart stands again beside it, what the carrier had in hand in its hold.
       */
      readonly kind: 'detachFromVehicle';
      readonly entity: Entity;
    }
  | {
      /** Ask one owned attached settler to step inside its vehicle: it boards on reaching the
       *  door node. Refused with `riderRefused` for a ship lying at sea. */
      readonly kind: 'boardVehicle';
      readonly entity: Entity;
    }
  | {
      /** Put one owned vehicle's whole crew onto its door node and free them (the original's `f` on a
       *  ship). Ignored for an unmoored ship, even beside land. */
      readonly kind: 'unloadPeople';
      readonly vehicle: Entity;
      /** Keep the commander seated, so the vehicle can sail or drive off without its passengers. Named
       *  addition: the original's order lands everyone. */
      readonly keepCommander?: boolean;
      /** Wait behind the vehicle's current order, so a ship docking lands its crew once it moors. */
      readonly queued?: boolean;
      /** Land the crew only from a ship moored at this shore point: a dock refused or replaced on the
       *  way leaves the crew aboard instead of landing it at another shore. */
      readonly mooring?: { readonly x: number; readonly y: number };
    }
  | {
      /**
       * Ask for `amount` units of `goodType` in one owned vehicle's hold (the original's `m`): the
       * amount is clamped so the wanted amounts over every good fit the type's `stockSlots`, and a cargo
       * hand, the commander or a seated carrier, fetches or flushes toward it. A vehicle nobody is
       * seated in takes the request and raises `vehicleCrewRefused` with `noCarrier`. An uncarriable
       * good is ignored.
       */
      readonly kind: 'setVehicleWanted';
      readonly vehicle: Entity;
      readonly goodType: number;
      readonly amount: number;
    }
  | {
      /** Ask for nothing in one owned vehicle's hold (the original's `n`): every wanted amount to 0, so
       *  a cargo hand flushes the hold out. The same `noCarrier` note as `setVehicleWanted`. */
      readonly kind: 'clearVehicleWanted';
      readonly vehicle: Entity;
    }
  | {
      /**
       * Load one owned cart or catapult into one owned ship `carrier` (the original's `q` then `s`): the
       * vehicle boards its own crew, drives to the carrier's door and rides inside. Refused with
       * `vehicleCrewRefused` when the carrier's `passengerJobs` exclude the vehicle's job, its vehicle
       * slots are full, its passenger room cannot take the crew, it lies at sea, or the door is off the
       * vehicle's continent.
       */
      readonly kind: 'loadIntoVehicle';
      readonly vehicle: Entity;
      readonly carrier: Entity;
      /** As `moveVehicle`'s; the carrier is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /** Take one owned vehicle off its carrier (`r`): a vehicle riding inside is set down on the
       *  carrier's door node, one still on its way is merely released. Refused with `vehicleCrewRefused`
       *  inside a ship that is not moored. */
      readonly kind: 'leaveCarrier';
      readonly vehicle: Entity;
    }
  | {
      /**
       * Send one owned scout exploring: it walks to unseen ground on its landmass, outward from where it
       * stands, eating and sleeping on the way, until nothing there is left unseen (`explorationFinished`).
       */
      readonly kind: 'explore';
      readonly entity: Entity;
      /** As `moveUnit`'s; a queue behind the sweep waits until nothing is left unseen. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Take one owned settler off its workplace, keeping its trade - the original's "Remove Work Place"
       * (`humanwindow` 32). Nothing re-employs it, so it stays trade-ful and unposted until the player
       * posts it again.
       */
      readonly kind: 'unassignWorker';
      readonly entity: Entity;
    }
  | {
      /**
       * Pin one owned builder to construction `site`, or to a damaged building it then mends whatever
       * fighting is near while its repair crew has room, so it works there over the nearest one. Only a job
       * that can run the build atomic qualifies; other trades take the `assignWorker` path. A road site or
       * an unfinished wall segment starts a run: the builder goes on to its owner's other sites of that
       * kind until none is left, and any other order to it ends the run.
       */
      readonly kind: 'assignBuilder';
      readonly entity: Entity;
      readonly site: Entity;
      /** As `moveUnit`'s; the site is judged when the order starts, and a queue behind it waits while the
       *  site stays unfinished or damaged, or the run lasts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Place or move one worker's flag to (x,y). An unposted gatherer searches its radius; an unposted
       * fisher uses it as the yard where the catch is banked. A carrier posted to a warehouse or a recipe
       * workshop collects loose goods around it for its post, a posted gatherer, hunter or fisher works
       * around it while it banks at its post, and a farm's sower tends his plot around it instead of around
       * the farm. Any other posted worker banks at its post, so the order is ignored. The flag itself holds
       * no stockpile.
       */
      readonly kind: 'setWorkFlag';
      readonly entity: Entity;
      readonly x: number;
      readonly y: number;
    }
  | {
      /** Take a posted worker's flag away: a carrier or gatherer works wherever its signposts reach again,
       *  a hunter and a farm's sower around the workplace, and a fisher searches for a shore from where it
       *  stands. */
      readonly kind: 'clearHaulFlag';
      readonly entity: Entity;
    }
  | {
      /**
       * Hold a gatherer to one good: its production counter for `goodType` becomes unlimited and every other
       * good its trade gathers `0`, as `setProductionGoods` with that one good writes them. `null` removes
       * the counters, so it gathers every good again. The good must be one the settler's trade gathers and,
       * for a flag-less gatherer posted to a building, one that building stocks. Cuts a harvest in progress.
       */
      readonly kind: 'setGatherGood';
      readonly entity: Entity;
      readonly goodType: number | null;
    }
  | {
      /**
       * Send one owned scout to erect a signpost at (x,y): it walks there and plays the build-guide
       * atomic (`jobtypes.ini` scout `allowatomic 43`, `viking_scout_build_guide`). Observation: the
       * signpost is instant and free.
       */
      readonly kind: 'placeSignpost';
      readonly entity: Entity;
      readonly x: number;
      readonly y: number;
      /** As `moveUnit`'s; the spot is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Make only the listed goods of a worker - the products of a craft worker's workplace or the goods a
       * gatherer's trade gathers: each listed good's counter becomes unlimited and every other one `0`, so
       * one good is "only this good". An empty list removes the counters, making every good unlimited
       * again. Goods the worker does not make are dropped, and a list with none left is ignored. The craft
       * rotation restarts at its first product.
       */
      readonly kind: 'setProductionGoods';
      readonly entity: Entity;
      readonly goods: readonly number[];
    }
  | {
      /**
       * Set how many more units of `goodType` a worker makes: `0` stops the good, `1..PRODUCTION_COUNT_MAX`
       * counts down one per started craft cycle or per gathered unit that lands, and `PRODUCTION_UNLIMITED`
       * never runs out. The count is clamped to `0..PRODUCTION_UNLIMITED`. A gathering trade takes only the
       * goods it gathers, any other worker only its workplace's products; every other good is ignored.
       */
      readonly kind: 'setProductionCount';
      readonly entity: Entity;
      readonly goodType: number;
      readonly count: number;
    }
  | {
      /**
       * Send one owned adult settler to drill at barracks `house` for `BARRACKS_DRILL_TICKS`; it comes
       * out enlisted as the base soldier class and stays qualified for the soldier trades. A settler that
       * already holds a fighter trade is refused: his barracks drill is `orderCoinDrill`. A barracks still
       * under construction is accepted: the settler waits beside its door until it stands. A `moveUnit`
       * order calls the errand off.
       */
      readonly kind: 'trainSoldier';
      readonly entity: Entity;
      readonly house: Entity;
      /** As `moveUnit`'s; the barracks is judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Send one owned soldier, armed or bare, to coin-drill at his side's finished barracks `house`:
       * each `COIN_DRILL_TERM_TICKS` term (15 s) inside takes one coin off its shelf as it starts and adds
       * the drill clip's points to his personal fight counter as it ends, term after term while he stays
       * below `COIN_DRILL_LIMIT`; then, or when no free coin is left, he walks back to where he stood.
       * Refused while the barracks holds no coin another ordered man does not speak for, so a group order
       * sends only as many men as there are free coins, in command order. Not the recruit's `trainSoldier`
       * enlistment. Any order that takes him, or a fight, calls the term off and gives its coin back; a
       * driller who dies mid-term, or whose barracks is razed, loses the coin.
       */
      readonly kind: 'orderCoinDrill';
      readonly entity: Entity;
      readonly house: Entity;
    }
  | {
      readonly kind: 'learn';
      readonly entity: Entity;
      readonly house: Entity;
      readonly target: 'job' | 'good';
      readonly typeId: number;
    }
  | {
      /**
       * Order one owned unmarried adult settler to wed the nearest eligible partner of its tribe; a
       * woman takes the nearest man with a trade before any civilian. A partner must be an
       * unmarried adult of the same tribe and player and the opposite sex, inside the settler's signpost
       * area; soldiers and scouts are ineligible on either side. The order
       * auto-cancels with `marriageUnmatched` when no eligible partner exists right now.
       */
      readonly kind: 'marry';
      readonly entity: Entity;
    }
  | {
      /**
       * House one owned adult settler's whole family (the settler, its spouse, their still-growing child)
       * in `house`. A home holds up to `homeSize` families (`houses.ini` `logichomesize`, 1..5 by level),
       * `furnishedFamilies` more while furnished; re-assigning moves the family out of its previous home. A
       * home beyond the settler's signpost reach still binds, and the settler stands lost as with
       * `assignWorker`.
       */
      readonly kind: 'assignHouse';
      readonly entity: Entity;
      readonly house: Entity;
    }
  | {
      /**
       * House a group of owned adult settlers' families in `house`, nearest the house first: the
       * homeless families while there are any, otherwise the families housed elsewhere, while it has a
       * free family slot. Every member is tried as its own `assignHouse`. Authored group order.
       */
      readonly kind: 'assignHouseGroup';
      readonly members: readonly GroupMember[];
      readonly house: Entity;
    }
  | {
      /**
       * Move one owned adult settler's whole family out of its home, freeing the family slot. Authored:
       * the original has no readable "remove from home" primitive; this mirrors the housed-as-one family.
       */
      readonly kind: 'unassignHouse';
      readonly entity: Entity;
    }
  | {
      /**
       * Put `goodType` on in equipment slot (`group`, `slot`); the good's `equip.category` must match
       * `group`. No source holding the good makes the errand return empty-handed rather than rejecting
       * the command.
       */
      readonly kind: 'equipGood';
      readonly entity: Entity;
      readonly group: EquipCategory;
      /** The misc row's slot index; 0 for the single-slot groups. */
      readonly slot: number;
      readonly goodType: number;
      /** Skip the walk back to the issue spot: the errand ends where the fetch, or the stow of a
       *  swapped-out good, leaves the settler. */
      readonly skipReturn?: boolean;
      /** As `moveUnit`'s; the good and slot are judged when the order starts. */
      readonly queued?: boolean;
    }
  | {
      /**
       * Take the good in equipment slot (`group`, `slot`) off at its stow store; a part-used unit is
       * instead destroyed in place.
       */
      readonly kind: 'unequipGood';
      readonly entity: Entity;
      readonly group: EquipCategory;
      /** The misc row's slot index; 0 for the single-slot groups. */
      readonly slot: number;
    }
  | {
      /**
       * Order one owned married woman to make a child of the chosen sex - a standing order that persists
       * until the birth succeeds. Re-issuing replaces the chosen sex.
       */
      readonly kind: 'makeChild';
      readonly entity: Entity;
      readonly child: (typeof CHILD_SEXES)[number];
    }
  | {
      /**
       * Raise or lower the alarm on one owned garrison building. While it is up the owner's civilians
       * shelter inside, up to the type's `shelterCapacity`, and the building fires the house bow; lowering
       * it releases everyone sheltering there.
       */
      readonly kind: 'setDefenceMode';
      readonly building: Entity;
      readonly enabled: boolean;
    }
  | {
      /** Allow or forbid one durable household good across `player`'s homes: its deliveries, and its use
       *  except holy oil's. Forbidding furniture moves out the extra families it housed. */
      readonly kind: 'setHouseholdGoodUse';
      readonly player: number;
      readonly effect: HomeQualityEffect;
      readonly allowed: boolean;
    }
  | {
      /** Set how many units of one good `player`'s storehouses keep between them; zero lifts the minimum.
       *  Clamped to `[0, STORAGE_MINIMUM_MAX]`. */
      readonly kind: 'setStorageMinimum';
      readonly player: number;
      readonly goodType: number;
      readonly amount: number;
    }
  | {
      /** Mark or unmark one good as priority in an owned finished store that keeps porters and a shelf
       *  for it: while it has room, its porters fetch the good from the owner's other stores. */
      readonly kind: 'setStorePriority';
      readonly building: Entity;
      readonly goodType: number;
      readonly priority: boolean;
    }
  | {
      /**
       * Open one of `player`'s finished storehouses to the ally `other`, or close it to them. While it
       * is open, `other`'s people fetch from it and deliver into it as into a storehouse of their own;
       * its stock, minimums and capacities stay `player`'s. Opening needs `friend` held both ways and a
       * human `other`; the headquarters is never shared. The sim closes it again when the friendship
       * ends or the store changes hands.
       */
      readonly kind: 'setStoreSharing';
      readonly player: number;
      readonly building: Entity;
      readonly other: number;
      readonly shared: boolean;
    }
  | {
      /**
       * Mark or unmark one owned construction site as prioritized: builders work a marked site before
       * every unmarked one, whatever the sites' standing. Only a building site takes the mark, so a
       * wall segment, a road site and a standing building refuse.
       */
      readonly kind: 'setConstructionPriority';
      readonly building: Entity;
      readonly prioritized: boolean;
    }
  | {
      /** Plant an owned finished barracks' rally flag at the half-cell node (x,y), snapped to legal flag
       *  ground: the soldiers it trains from now on each take their own place in the ranks around it as
       *  their guard post. A building that is no barracks, or not finished, skips the command, and so does
       *  a node on another land than the barracks' own. */
      readonly kind: 'setRallyPoint';
      readonly building: Entity;
      readonly x: number;
      readonly y: number;
    }
  | {
      /** Take a barracks' rally point away: its recruits stay where they step out again. */
      readonly kind: 'clearRallyPoint';
      readonly building: Entity;
    }
  | {
      /** Light or put out a temple's holy fire (owner ruling): put out, it burns no fuel and blesses no
       *  one. Refused for a house that burns no fuel. */
      readonly kind: 'setTempleFire';
      readonly building: Entity;
      readonly lit: boolean;
    };

/**
 * The units a player's order addresses, whose voices answer it, or none for a command aimed at a
 * building, the map or the seat itself. `entity` is the unit-order vocabulary's addressee field (an
 * order's other party rides as `chest`, `target`, `house`...); a group order addresses every member.
 * The panel pickers answer too: the job, equipment, produced-good, learn and trader windows.
 */
export function orderedSettlers(command: Command): readonly Entity[] {
  if ('entity' in command) return [command.entity];
  if ('members' in command) return command.members.map((member) => member.entity);
  return [];
}
