# Mission system contract

The engine that runs a map's `[MissionData]` script. `packages/sim/AGENTS.md` applies in full; the
format and the execution semantics live in [`docs/formats/MISSIONS.md`](../../../../../docs/formats/MISSIONS.md).

## What is content and what is state

- The script is an immutable input, like the content set: `Simulation.missions`, reachable as
  `ctx.missions`. Definitions are absent from saved state and the per-tick state hash. A save records
  the resolved program's fingerprint and restore rejects a different supplied program;
  [the save format](../../../../../docs/DATA-FORMAT.md) owns that identity check.
- Only what a pass changes is state: the `MissionState` records, keyed by the mission's index in that
  script. A record holds flags and ticks, never a definition.
- Ids reaching this module are numeric. Names are resolved at the app boundary, so nothing here joins
  against `ir.json`, and no evaluator may grow a rule keyed on a specific id.

## Evaluating

- The script loads on the first tick it is enabled, which starts its clock (`missionClock`) at 1. A
  pass runs on that tick (the load pass, a deliberate deviation so a map opens on its briefing) and
  whenever the clock is a multiple of `MISSION_EVALUATION_TICKS`. Timers compare clock values, never
  raw ticks. A pass visits missions in index order. Order is the contract: a mission a result
  activates is visited later in the same pass.
- What a map relies on is the format's "Rule semantics" (`docs/formats/MAP-FORMAT.md`): changing a
  clause there is a format change (`MAP-FORMAT.md` "Changing the format"), never a change of this
  module alone.
- Goal flags are rewritten by every check and never latched. Activation records the clock only on the
  inactive-to-active transition. A computer plan switches a mission on between passes only through
  `switchOnMissionOutsidePass`, which records the activation as `setMissionActive` does, at the clock
  of its tick; the next pass judges it.
- Randomness comes from `ctx.rng` alone, drawn only where the original draws or a line of our own
  says it draws (`Chance` once per judging, `ActivateRandomMissions` once per pick, `EquipHumans` with
  a share once per member who could take its good), so a run and its replay fire on the same ticks.
- An opcode with no evaluator reports through the `missionUnsupported` event and never throws. A goal
  that cannot be judged is unknown. A rule fires only when its known goals establish success, so
  negation never turns an unavailable answer into success. A result that does run but cannot act on the world reports `missionResultFailed`, which is
  the map's data being wrong rather than this build being incomplete.

## Changing the world

- A result goes through the seam a command handler would: `spawnSettler`, `spawnAnimalHerd`,
  `placeBuilding`. It never assembles an entity of its own, so a scripted unit and a placed one carry
  the same components in the same order.
- A script removal is not a death: only a drained life pool reaches the reaper and the player tallies.
  Script damage to people drains it through the wound seam a landed blow uses (`woundBearer`), sparing
  an invulnerable person and a child, so its deaths are ordinary deaths.
- Three goals write as well as read: `BuildHumans`, `BuildHouses` and `BuildVehicles` stamp the object
  id on what they counted, which is why they collect and sort where the other counting goals do not.

## The behaviour mask

Each bit is read by the system that owns its mechanic: a result writes the mask and the needs,
planner, combat, command, trade and movement systems decide what it means. An evaluator here reads a
bit only for a mechanic that is the script's own - script damage checks the indestructible house bit,
because no other system deals that damage. Anything else would put one mechanic in two places.

## The unlock tables

A result writes a player's script unlock tables (`components/players/unlocks.ts`). The progression gates read
the enabled table beside saved technology discoveries, and the `JobEnabled` and `GoodProduceable` goals go
through those gates rather than the table, so a script and a settler unlock one and the same thing.
The allowed table overrides initial tribe permissions and saved map bans. Progression and UI probes
share the same player-and-tribe gates; Allow grants permission, Enable grants availability.
Natural discoveries persist in the lazy `TechnologyDiscoveries` singleton; individual school
qualifications live on `SettlerProgress`. The common progression contract is in
[`PROGRESSION.md`](../../../../../docs/formats/PROGRESSION.md).

## The player tables

A result that changes a player's standing writes a player table beside the world, never an entity: a
stance, a lock, a verdict, an AI flag, an attacked-by mark, a lootless seat. A verdict is read by the
match outcome and announced through the match events, a lock by a seat's own `declareDiplomacy` and a
lootless seat by the reaper; the rest are read here or not yet at all. A reveal goes
through `FogState` like the vision system's own stamps. A scripted map declares its mortal seats
with `setMatchParticipants` in script-victory mode: death checks run for even one seat, while only
script results award victory. A multiplayer map declares goals mode instead: a verdict result announces immediately and
raises the goal table's rows; the match system's goal check decides without repeating that announcement. The default elimination mode
preserves the skirmish rule.

The tribute table is the one player table of this module a seat command reads and writes: `tributes.ts` counts and
drains the payer's houses through the same stock seams the goods results use, and the command system
hands `payTribute` to it. The window's read of the table is the `Simulation` probe, never the component.

The button table is the other: a result shows, hides or locks a button for a seat, and the command
system hands `pressButton` to `buttons.ts`. The question table works the same way: a result asks a seat
a question, which stays open in the table until `answerQuestion` (`questions.ts`) or, for a computer
seat, the clock's pass answers it. A press or an answer is never state. It runs a pass of its own on its tick
(`runActPass`) over the active missions that hold a `ButtonPressed` or `QuestionAnswered` goal of that act,
found through an index built once per script (`waiting.ts`), and those goals hold in that pass alone, so
no other mission is judged or draws off the clock's beat.

## The display

One-shot presentation effects emit events: cutscenes, map films, sound, music played once, camera,
selection, earthquakes and centre-screen notices.
The replayable briefing page, bounded delivered-page history, info lines, scripted human names, marker
slots, weather regions, the darkness, interface highlights, music choices and camera holds are saved
and hashed state. `Simulation.missionPresentation()` returns detached marker, weather, highlight,
darkness, music and camera hold snapshots for initial display and restore; live events still carry
their deltas, except that a highlight or music event only tells the app to read its list again. The
camera hold event carries every seat's holds, sent by a hold line and by the pass a timed hold ends at. Weather regions retain
write order, including zero-density clears, so overlapping regions survive save/load identically.
An info line stores what to tally, never the tally; its probe shares the area-goal counting helpers. A
countdown, on an info line or a goal text, is the tick it runs out on, which the display counts down
on its own clock, so the state does not change every second.
A cutscene or a map film halts the pass after its mission, whichever seat it is for; the briefing page and
history are kept per addressed seat, and a reader names its viewer.

Landscape placements and type footprints are immutable numeric map input. Scripted replacements,
removals, build bans and tint colours are lazy `LandscapeEdits` state, saved and hashed.
The ground graph excludes those placements; their collision is a derived overlay shared by routing
and placement. Resource-backed objects use the existing resource lifecycle. The app reads detached
edits after change events and on restore, then updates retained landscape sprites and terrain buffers.
Color changes do not invalidate collision caches.

## Sub-missions

A pass defers its sub-mission request until after the mission walk. End takes precedence over start;
multiple starts use the last request. The app owns loading, the frozen parent save stack and its
validation. `missionSubMission` stops the app frame at the emitting tick boundary, before another
simulation step. A headless host must handle this event itself when running multiple worlds.
Shared counters cross in saved state alone: in as start values given with `setMissionsEnabled`, out
through `withMissionCounters` on the parent save before anything restores or stores it. Never write
them to the restored world: its replay would miss them.

## Cost

A pass costs the active missions and their goals. An evaluator that addresses mission object ids goes
through `missionMembers`, `someMissionMember` or `missionGroupGone` (`targets.ts`), which read the id
index, never a walk over every entity. Id 0 is the exception: it names every unit of its kind never
given an id, nearly the whole kind. A human or house lookup walks that kind's store once per check,
like the counting goals, and a test of existence stops at the first match; the vehicle index keys its
untagged vehicles, and the untagged animals keep a list of their own, as the settler store they share
holds every human. A goal between two groups (`missionGroupsNear`) indexes the named side and walks
the untagged one to its first match, never collecting it. A goal between one seat's units and
another seat's buildings indexes the buildings, which stand still, and walks the units. An index of the untagged humans or houses
would hold nearly the same set and only add upkeep on every spawn and stamp. A goal that only counts
what a player has
standing walks the population once per check and allocates nothing; keep it that way rather than
sorting or collecting to count. A goal that stamps what it counted must leave an id already held
alone, or it rebuilds the object index and re-clones its matches every pass. A mission probed by
several `CheckMission` goals is evaluated once per probe, which also redraws its `RandomTimeGone`
spans and its `Chance` draws; the original does the same for its spans, so do not add a per-pass memo
without saying what it does to the RNG stream. Script counters live in `MissionState` beside the
records; a `sinceActivation` casualty goal's baseline is recorded on activation, only for a mission
that holds one, so neither costs a pass anything. A group health goal goes through `someMissionMember`
and stops at the first member at or below its share; for id 0 that is the walk of the kind's store
above, as for the other untagged-group goals. A carried-equipment goal does the same, and for every
member makes two such stops: the first living member, then the first without the good. A number a line reads
from the map (`live-lines.ts`) costs what the goal counting the same costs, once per judging or run,
and a place that follows a group costs the id index's first member on the map; an untagged group may
not be followed, as finding its first member would walk the kind. `lineNow` is the one reader, so no
evaluator or executor tells a read number or a moved place from a written one. The area lines of ours walk what they act on
once per firing, as `HealHumansInArea` does: people through the person store, fish through the swarm
region index and the area's rings, the rings only until every fish has a place and only those that
cross the map, so a firing costs at most the map's node count however far off its point lies.

A landscape result costs the placements within its area and their cells, never the map: the live
placements are looked up by node, the collision layer and the placement grid take each edit as a
delta, and the route check reads only the laid placement's cells. A whole-map removal of one type
costs that type's placements, read from a per-terrain type index built on first use, never the nodes. Maps loop such results every pass
(a pressure plate is removed and laid again every three seconds), so a map-sized read here is a
stall the player sees on that cadence.
