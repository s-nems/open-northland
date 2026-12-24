import type { CustomRulesPatch } from '../../components/custom-rules.js';
import type { MatchGoal, MatchVictory } from '../../components/match.js';
import type { Paper } from '../../components/players/papers.js';
import type { DiplomacyState } from '../../components/rules.js';
import type { Entity } from '../../ecs/world.js';

/** Commands that change deterministic world-wide simulation rules. Each sets its rules singleton in
 *  `components/rules.ts`, so the setting hashes and replays like any other state. */
export type RulesCommand =
  | {
      readonly kind: 'setPlayerPlacementTribes';
      readonly player: number;
      readonly tribes: readonly number[];
    }
  | {
      /** Toggle the needs mechanic globally (`WorldRules.needsEnabled`). */
      readonly kind: 'setNeedsEnabled';
      readonly enabled: boolean;
    }
  | {
      /**
       * Set the fog-of-war mode globally (`FogRules`). The VisionSystem rebuilds the masks the same
       * tick, and switching to `OFF` drops them, resetting exploration history.
       */
      readonly kind: 'setFogMode';
      /** The target {@link import('../../components/rules.js').FOG_MODE} id; a value `isFogMode`
       *  rejects is skipped. */
      readonly mode: number;
    }
  | {
      /**
       * Toggle allied vision globally (`AlliedVisionRules`): while enabled, players holding mutual
       * `friend` stances who have mutually met on the map explore, see and meet through one fog mask
       * in every mode, regrouped at each vision rebuild as stances or contacts change. Inert in a
       * mapless sim, which keeps no fog.
       */
      readonly kind: 'setAlliedVision';
      readonly enabled: boolean;
    }
  | {
      /**
       * Toggle signpost-navigation confinement globally (`SignpostRules`): while enabled, a civilian
       * settler may only work and walk within its local reach plus a reachable signpost group's circles.
       * Default off, a named deviation from the original.
       */
      readonly kind: 'setSignpostNavigation';
      readonly enabled: boolean;
    }
  | {
      /** Multiply every storage building's stock slots by `factor` (`StorageRules`); a factor
       *  `setStorageCapacityFactor` rejects is skipped. Default 1. */
      readonly kind: 'setStorageCapacity';
      readonly factor: number;
    }
  | ({
      /** Change the host's custom match rules (`CustomRules`): each field named replaces its rule, and
       *  a field `setCustomRules` rejects is skipped alone. Every rule defaults to the standard game. */
      readonly kind: 'setCustomRules';
    } & CustomRulesPatch)
  | {
      /** Allow or ban papers for every player (`PaperRules`); a ban also takes the papers already held
       *  but a headquarters paper. Default on. */
      readonly kind: 'setPapersEnabled';
      readonly enabled: boolean;
    }
  | {
      /** Let wells and hives stand off plantable ground (`BioGroundRules`). Default off. */
      readonly kind: 'setBioGroundWaived';
      readonly waived: boolean;
    }
  | {
      /**
       * Toggle the profession-progression tech tree globally (`ProgressionRules`): while disabled, the
       * `needfor*` XP thresholds and the `jobEnables` presence graph stop gating civilian jobs and goods.
       * Default on.
       */
      readonly kind: 'setProfessionProgression';
      readonly enabled: boolean;
    }
  | {
      /**
       * Toggle the map's mission script (`MissionRules`): while enabled the MissionSystem evaluates
       * the script the world was built with. Default off, and inert in a world wired with no script.
       * `counterStarts` is what the script's first counters start at, by index, in place of its own start
       * values; a script that already loaded ignores it.
       */
      readonly kind: 'setMissionsEnabled';
      readonly enabled: boolean;
      readonly counterStarts?: readonly number[];
    }
  | {
      /**
       * Set the directed diplomatic stance player `from` holds toward player `to`. Sets the
       * `DiplomacyRules` singleton (created on first use), so the table hashes and replays like any
       * other state.
       */
      readonly kind: 'setDiplomacy';
      readonly from: number;
      readonly to: number;
      readonly state: DiplomacyState;
    }
  | {
      /**
       * Open a lobby peace among `players` until match tick `untilTick` (`PeaceRules`), replacing any
       * earlier one: while it holds, the members cannot harm each other. A deadline not after the
       * applying tick opens none.
       */
      readonly kind: 'setPeaceTime';
      readonly untilTick: number;
      readonly players: readonly number[];
    }
  | {
      /**
       * Declare the seats that play the skirmish match (`MatchRules`), replacing any earlier set. An
       * invalid slot is dropped. A world that never declares one runs no match: nobody dies or wins.
       */
      readonly kind: 'setMatchParticipants';
      readonly players: readonly number[];
      /** Script mode checks deaths even for one seat and leaves victory to MissionWon; goals mode
       *  plays a multiplayer map's `goals` table. */
      readonly victory?: MatchVictory;
      readonly goals?: readonly MatchGoal[];
      /** Seats beyond `players` the goal table checks: those on the map that cannot die. */
      readonly goalSeats?: readonly number[];
      /** Goals mode only: the two seats of a duel, participants whatever `players` says. The match counts
       *  them alone, and the first verdict of either decides both. */
      readonly duel?: readonly number[];
    }
  | {
      /**
       * Declare the seats nobody plays (`UnplayedSeats`), replacing any earlier set. A map script
       * stands nothing for them and hands them nothing. An invalid slot is dropped.
       */
      readonly kind: 'setUnplayedSeats';
      readonly players: readonly number[];
    }
  | {
      /** Local free play after the result; shared sessions never accept this trusted command. */
      readonly kind: 'continueMatch';
      readonly player: number;
    }
  | {
      /** A saved world entering multiplayer loses its local post-result command grants. */
      readonly kind: 'endMatchContinuation';
    };

/**
 * Replayable admin commands that drive existing mechanics during testing: each mutates through the one
 * command path, so a debug poke replays and hashes like any order, and each is a no-op when the target is
 * dead or the wrong kind. No system or AI emits them, so goldens stay put. Source basis: test affordances
 * over existing systems rather than original mechanics.
 */
export type DebugCommand =
  /** Kill `target`, a settler, animal or vehicle only: drain its `Health` pool to 0 so the CleanupSystem
   *  reaps it next tick with the normal `settlerDied` or `vehicleDestroyed` event. A building under
   *  construction carries a `Health` pool but is not killable here; `demolish` owns its worker-unbind
   *  seam. */
  | { readonly kind: 'debugKill'; readonly target: Entity }
  /** Take a resource node, a berry bush or a loose ground pile off the map at once, leaving nothing. */
  | { readonly kind: 'debugErase'; readonly target: Entity }
  /** Set a living building or unit to 1..100 percent of its health pool, retaining at least one HP.
   *  An unfinished building uses its built pool; an upgrade keeps the standing building's pool. */
  | { readonly kind: 'debugSetHealth'; readonly target: Entity; readonly percent: number }
  /** Hand `player` one `paper` outright, as a chest would; dropped for a slot outside `[0, MAX_PLAYERS)`,
   *  when the player's slots are full or while papers are banned. */
  | { readonly kind: 'grantPaper'; readonly player: number; readonly paper: Paper }
  /** Set `target`'s needs to whole-percent levels (`0` fully sated, `100` maxed, where the NeedsSystem's
   *  starvation and rest drives kick in); an omitted need is left untouched. */
  | {
      readonly kind: 'debugSetNeeds';
      readonly target: Entity;
      readonly hunger?: number;
      readonly fatigue?: number;
      readonly piety?: number;
      readonly enjoyment?: number;
    }
  /** Fill `target` building's declared stock slots to capacity, or only `goodType` when supplied; a
   *  construction site gets its construction bill instead. An undeclared good or a building without a
   *  `Stockpile` is a no-op. */
  | { readonly kind: 'debugFillStockpile'; readonly target: Entity; readonly goodType?: number }
  /** Finish `target`'s construction now, regardless of delivered material or builder labor: full
   *  `Health`, marker removed, `buildingFinished` emitted. An already-built building is a no-op. */
  | { readonly kind: 'debugCompleteConstruction'; readonly target: Entity }
  /** Teleport `target`, a human standing on the map, to half-cell node (`x`, `y`) as a script's teleport
   *  does. Dropped when the node is off the map or its terrain is unwalkable (water, cliffs), so a click
   *  in the sea never strands anyone; a landing on a building body is pushed to the nearest free node. */
  | { readonly kind: 'debugTeleport'; readonly target: Entity; readonly x: number; readonly y: number }
  /** Make every human `player` owns, now and later, unharmable as a map script's invulnerable bit does,
   *  or lift that again; a slot outside `[0, MAX_PLAYERS)` is dropped. */
  | { readonly kind: 'debugSetInvulnerable'; readonly player: number; readonly enabled: boolean }
  /** Chill `target`, a living body on the map, by `points` of frost (`FROST_FULL` freezes it solid),
   *  as an ice attack would. */
  | { readonly kind: 'debugChill'; readonly target: Entity; readonly points: number };
