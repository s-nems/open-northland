# Mission system contract

Runs a map's script. [`MISSIONS.md`](../../../../../docs/formats/MISSIONS.md) holds the original's
semantics, and maps rely on every clause of
[`MAP-FORMAT.md`](../../../../../docs/formats/MAP-FORMAT.md#rule-semantics) "Rule semantics": changing one
is a change of the map format, not of this module alone.

- The script is input, like content. Only what a pass changes is state (`MissionState`); a definition
  never enters a save or the hash.
- `ctx.rng` draws are part of the behavior: an added, skipped or reordered draw moves every later one.
  A `CheckMission` probe draws again for the conditions it judges, so do not memoize it per pass.
- A result changes the world through the seam a command uses (`spawnSettler`, `spawnAnimalHerd`,
  `placeBuilding`), so a scripted unit carries the same components as a placed one.
- Removing a unit by script is not a death and reaches no tally. Script damage to people goes through
  `woundBearer` and spares children and the invulnerable, so its deaths are ordinary ones.
- A result writes the behaviour mask, and the system that owns the mechanic reads the bit; a second reader
  here would put one rule in two places. Read a bit here only for what the script itself does, as script
  damage does for an indestructible house.
- `JobEnabled` and `GoodProduceable` ask the progression gates, not the unlock tables, so a script and a
  settler unlock the same thing.
- What the display must still show after a load is saved state and part of
  `Simulation.missionPresentation()`; its event only carries the change. A passing effect (sound, camera
  move, earthquake) is an event alone. Store a countdown as the tick it ends on and an info line as what to
  count, so state does not change every second.

## Cost

Maps repeat some rules on every pass, so a slow line is a stall the player sees every three seconds.

- Look group members up through `missionMembers`, `someMissionMember` or `missionGroupGone`. Group 0 is
  every unit never given a group, nearly the whole kind: stop at the first match and do not collect it.
- A goal that only counts allocates and sorts nothing.
- A landscape result costs the placements in its area and their cells, never a map-sized read or a rebuilt
  collision layer: a pressure plate is removed and laid again on every pass.
