import type { Membership, PersonStage } from '@open-northland/data';

/**
 * One equipped item in a {@link spawnSettler} `equipment` payload. `goodType` is the equip good's
 * `typeId`; `degreeOfUsePct` is the item's used-up fraction as a whole percent `0..100`, omitted for a
 * fresh item and meaningful only for a wearing good.
 */
export interface SettlerEquipmentSlot {
  readonly goodType: number;
  readonly degreeOfUsePct?: number;
}

/**
 * A {@link spawnSettler} `equipment` payload - which items a spawned settler wears. Each field is one
 * slot; `misc` is the consumable list (padded/truncated to the component's fixed misc-slot count). Any
 * omitted / null slot is empty.
 */
export interface SettlerEquipment {
  readonly boots?: SettlerEquipmentSlot | null;
  readonly tool?: SettlerEquipmentSlot | null;
  readonly weapon?: SettlerEquipmentSlot | null;
  readonly armor?: SettlerEquipmentSlot | null;
  readonly misc?: ReadonlyArray<SettlerEquipmentSlot | null>;
}

/**
 * Put a vehicle of `vehicleType` on the map at half-cell node (x,y) for `tribe`, at full hit points
 * with an empty hold and no crew. A ship spawns moored when land lies within its door distance. Trusted
 * only: a yard's finished site, a decoded map's `setvehicle`, a chest reward. A `vehicleType` the
 * content lacks is skipped.
 */
export interface CreateVehicleCommand {
  readonly kind: 'createVehicle';
  readonly vehicleType: number;
  readonly x: number;
  readonly y: number;
  readonly tribe: number;
  /** The owning player (a slot in `[0, MAX_PLAYERS)`; stamps an `Owner`). Omit for a vehicle nobody
   *  commands. */
  readonly owner?: number;
  /** The {@link MissionObjectId} to stamp; omit or 0 for a vehicle no script addresses. */
  readonly missionId?: number;
  /** Authored cargo (a decoded map's `addgoods` after `setvehicle`): each entry is stowed and booked in
   *  the hold up to the type's budget and, with no carrier seated yet, asked for in the same amount, so
   *  a carrier attached later leaves it aboard until a player asks for less. */
  readonly goods?: readonly { readonly good: number; readonly amount: number }[];
  /** For a ship: stand it instead on the nearest node within a few door distances of (x,y) it may lie
   *  on moored (its disc in open water clear of other vehicles, land at its door distance), skipping the
   *  command when none is in reach. The admin spawn tool sends it. */
  readonly berth?: boolean;
}

/** Commands that create living settlers, wildlife herds or vehicles, and wire the families a map places. */
export type SpawnCommand =
  | CreateVehicleCommand
  | {
      /**
       * Spawn one {@link Settler} of `jobType` for `tribe` at (x,y). Every settler, civilians included,
       * is stamped a {@link Health} pool: a positive `hitpoints` sets its size, otherwise it is the
       * person's `HUMAN_HITPOINTS`. A soldier is spawned in the soldier's trade with his weapon good in
       * `equipment.weapon`, which plays him as its class; a soldier class's own job is refused for a
       * people's person. A woman or a child is spawned in the civilian's trade with her `stage` and
       * `female` beside it; the job they fold into is refused. A hero is spawned in the hero profession
       * with his `hero` beside it; the job he is played as is refused. A monster is spawned of its
       * `species` alone, without a `jobType`.
       */
      readonly kind: 'spawnSettler';
      /** The job of the person's profession, or 0 for a person without one; absent for a monster. */
      readonly jobType?: number;
      /** For the hero profession, which hero (`heroes[].typeId`; stamps a `Hero`); omit it for the hero
       *  the profession's own job is played as. Refused beside any other profession. */
      readonly hero?: number;
      /** A monster's species (`species[].typeId`; stamps a `Monster`), of the spawn's `tribe`. Refused
       *  beside a profession, a stage, a sex or a hero; a person of a monster tribe is refused without
       *  one. */
      readonly species?: number;
      /** The stage of life before grown the person starts at (stamps an `Age` at zero ticks); omit for a
       *  grown one. */
      readonly stage?: PersonStage;
      /** A woman, a girl or a baby girl (stamps `Female`); omit or false for a man. */
      readonly female?: boolean;
      /** `seat` for a person of his seat's own people, as a map that names no tribe for him makes him;
       *  omit or `pinned` for one of the people `tribe` names. A hero and a monster are pinned whatever
       *  it says. */
      readonly membership?: Membership;
      readonly x: number;
      readonly y: number;
      readonly tribe: number;
      /** The settler's max hitpoint pool, `PLACED_HITPOINTS_MIN`..`MAX`, which an imported payload is
       *  refused past; omit it for the stage-appropriate pool above. */
      readonly hitpoints?: number;
      /** A combatant's worn armor class (a `[armortype]` tier 1..4; stamps an `Armor` component), which
       *  selects the damage column an incoming hit reads. Omit (or a non-positive value) for an
       *  unarmored combatant - every hit then lands on class 0. */
      readonly armorClass?: number;
      /** The settler's worn equipment (stamps an `Equipment` component), beside the combat `armorClass`
       *  above. The weapon slot is what he fights with: omit it and a soldier is bare-handed. Omit the whole
       *  and the settler carries none. A hero keeps his class's arms and takes only the bag goods a hero
       *  may carry. */
      readonly equipment?: SettlerEquipment;
      /**
       * The settler's walk pace as ticks to cross one tile (an explicit distance override: a
       * `MoveSpeed{perTick = ONE/moveSpeed}` is stamped, so a larger value walks a slower step). Omit
       * (or a non-positive value) and the settler carries no `MoveSpeed` and walks the original's
       * per-step cost (`walkStepTicks`).
       */
      readonly moveSpeed?: number;
      /** The player that owns this settler (a slot in `[0, MAX_PLAYERS)`; stamps an `Owner`). An explicit
       *  out-of-range value rejects the command; omit it for a neutral settler. Orthogonal to `tribe` (the
       *  civilization). Only an owned settler is selectable/orderable. */
      readonly owner?: number;
      /** Starting specialization XP as `[trackTypeId, points]` pairs. Omit for a fresh settler. */
      readonly experience?: ReadonlyArray<readonly [number, number]>;
      /** A gatherer's starting resource pick, narrowing its auto-planted work flag to one good (a decoded
       *  map's `setproducedgood`). Omit to gather every good the trade may harvest. Ignored for a
       *  non-gathering trade, or a good that trade cannot harvest. */
      readonly gatherGood?: number;
      /** The half-cell anchor of the home this settler moves into as it spawns (a decoded map's
       *  `attachtohouse`), admitted on the same terms as an `assignHouse` order minus its signpost area
       *  gate. Omit for a settler its map leaves homeless. */
      readonly home?: { readonly x: number; readonly y: number };
      /** The half-cell anchor of the workplace this settler is posted to as it spawns (a decoded map's
       *  `attachtohouse`). Only its own trade's slot is taken, so a full or unrelated building leaves it
       *  unposted rather than demoting it to a hauler. `product` (the map's `setproducedgood`) is the good
       *  a craft worker starts on; one the workplace does not make leaves the fresh hire's default. */
      readonly workplace?: { readonly x: number; readonly y: number; readonly product?: number };
      /** The half-cell anchor of the vehicle this settler crews as it spawns (a decoded map's
       *  `attachtovehicle`), through the attach gate: the first attached becomes the commander. With
       *  `inside` (a following `moveintovehicle`) it boards at once, off the map. Omit for no seat. */
      readonly vehicle?: { readonly x: number; readonly y: number; readonly inside: boolean };
      /** The {@link MissionObjectId} to stamp; omit for a settler no mission addresses. */
      readonly missionId?: number;
      /** The `sethuman` behaviour mask, stamped as a {@link MissionBehaviour}; omit (or 0) for none. */
      readonly behaviourFlags?: number;
      /** The map's `[misc_humannames]` name for this settler, as a string id in the map's own table;
       *  omit for a settler the map left unnamed. */
      readonly nameStringId?: number;
      /** The recipes of the people group the map places or spawns this settler in, stamped as a
       *  `ScriptedLook`; omit (or leave empty) for a settler the map gave no look. */
      readonly paletteRecipes?: readonly string[];
      /** How large the settler draws, in percent of its look's size (stamps a `VisualScale`); omit for full
       *  size. An imported payload holds it to the placed bounds (`PLACED_SCALE_MIN_PCT`..`MAX_PCT`). */
      readonly scalePct?: number;
      /** His blows and shots chill what they hit (stamps a `FrostBlows`); omit for none. */
      readonly frostBlows?: boolean;
    }
  | {
      /**
       * Spawn a herd of an animal tribe around a birth point: `maximumgroupsize` creatures of `tribe`
       * scattered within `maximumdistancetobirthpoint` of (x,y). A `tribe` with no `animaltypes` record
       * is skipped.
       */
      readonly kind: 'spawnAnimalHerd';
      readonly tribe: number;
      readonly x: number;
      readonly y: number;
      /** Herd-size override: spawn exactly `max(1, count)` creatures instead of the record's
       *  `maximumgroupsize` - a decoded map's `setanimal` places one animal at its authored
       *  half-cell. Omit for the record's herd size. */
      readonly count?: number;
      /** The {@link MissionObjectId} to stamp on every member of the herd. */
      readonly missionId?: number;
      /** The player that owns the herd (a slot in `[0, MAX_PLAYERS)`; stamps an `Owner`). Omit, or
       *  name the wild slot a `setanimal` writes, for creatures nobody owns. */
      readonly owner?: number;
      /** The `setanimal` flags word stamped on every member as `AnimalFlags`; omit (or 0) for none. */
      readonly flags?: number;
      /** Every member stands on its own point as {@link HoldsPlace} says. */
      readonly holdsPlace?: boolean;
    }
  | {
      /** Wed the woman placed on `woman` to the man placed on `man` at once, with no wedding walk (a
       *  decoded map's `marry`). Each is the half-cell a `spawnSettler` named; nobody eligible there
       *  leaves both single. */
      readonly kind: 'marryPlaced';
      readonly woman: { readonly x: number; readonly y: number };
      readonly man: { readonly x: number; readonly y: number };
    }
  | {
      /** Make the child placed on `child` the child of the woman placed on `woman` and of her husband
       *  (a decoded map's `childOfWoman`), each named like `marryPlaced`'s. */
      readonly kind: 'parentPlacedChild';
      readonly child: { readonly x: number; readonly y: number };
      readonly woman: { readonly x: number; readonly y: number };
    };
