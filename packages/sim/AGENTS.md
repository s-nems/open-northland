# Simulation package contract

`packages/sim` is the deterministic, headless rules engine. [`ECS.md`](../../docs/ECS.md) describes the
model.

## State

- Every peer of a multiplayer match runs this code and must reach the same bytes. The hygiene scan
  catches clocks, `Math.random`, transcendental `Math` and locale calls. It does not catch `**` with a
  fractional exponent, a choice that depends on iteration order, or gameplay state kept outside the
  `World`. A module-level cache is keyed by world or content and must never change a result.
- A tick is one synchronous function: no workers, async or shared memory inside the sim, because state
  could then depend on the number of cores.
- Before tick zero authored setup may write components directly. After that, code outside the sim
  changes it only through serializable commands: a direct write is in no replay and on no other peer.
- Change a component in place only on the value `World.mut` or `tryMut` returns, taken in the same scope.
  A cast over the read-only view of `get` leaves snapshots, caches and the sync digest stale. In a hot
  loop read first and take `mut` only when a field really changes, because taking it already invalidates
  what is cached on the component.
- Clear an optional field by assigning `undefined` (typed `field?: T | undefined`), not with `delete`,
  which turns the object into a slow dictionary. The hash, saves and snapshots read `undefined` as absent.
- Give every component its own payload objects. One shared with another component or a module constant
  makes the next save export throw, since a restore would split it into separate copies.
- Copy a shared cached list (`canonicalQuery`, `canonicalEntities`, the seat rosters) before sorting or
  editing it. Do not freeze one: a `for...of` site that ever meets a frozen array allocates for every
  element of every array it walks.
- Queries run in deterministic insertion order. Sort by ascending id, or a tuple such as `(distance, id)`,
  only where the order picks a winner or reaches saved output. Sorting a membership check or a sum costs
  time and hides which order matters.

## Snapshots

- A walker's `Position` in a snapshot is the start of the leg he walks, not where he stands. Read
  `positionAt(Position, snapshot.tick)`, compare snapshots through `componentsAtTick`, and narrow what a
  position-bucket query returns with `positionAt`, since it is a superset. A shot in flight has no
  `Position`: its place follows from its `Projectile`.
- A component marked `simOnly`, or a field in `simOnlyFields`, never reaches a snapshot. A reader that
  needs it drops the mark.

## Pace of actions

- What makes an entity walk, strike or work faster or slower writes `ActionPace`, or like frost joins
  `actionPacePct`; it never scales a duration at the call site. A step, a swing, a work action and a craft
  batch read the pace once as they start, and nothing re-times one in flight.
- Start every atomic through `addCurrentAtomic`. Code that re-arms a running one goes through
  `paceAtomic`, or sets `duration` and clears `clipTicks` together, or the clip's events fire on wrong
  ticks.
- Clip events (blows, needs, stock, sound) are authored in the clip's ticks, not the action's. Convert with
  `clipClockAt` and `actionTickAtClipTick`; do not use `elapsed` as a frame.
- What an action gives or costs per playthrough, such as experience and gear wear, speeds up with its
  pace. Decide whether the feature wants that.
- Deck archers, shelter fire, war vehicles, vehicle travel and wildlife without a step period keep their
  own clocks and ignore the pace.

## Movement and timing

- A group order starts every member moving in the tick it applies. Cut its cost with cheaper searches,
  not by spreading path requests over ticks: that delay is one the player sees.
- Time a system from the caller through `Simulation.setInstrument`; no clock enters sim source.

## People and houses

- A building stands as a look and holds no tribe. Read what depends on its house (nation, footprint, hit
  points, stages) through `systems/readviews/house.ts` and `systems/footprint/geometry.ts`, not from the
  `Building` fields. Walls and wonders belong to every nation, so theirs is undefined.
- `Settler.jobType` is not always the job he plays: a soldier plays the class of the weapon he holds, and
  children, women, heroes and monsters play jobs of their own. Key content rows by `settlerIdentity`, ask
  what he is through `systems/readviews/people/` and what he fights with through `armedWith`. Change a
  weapon only through `wieldWeaponGood` and `unwieldWeapon`, which also settle the class change.

## Computer players

- `systems/computer-player` plays a seat on its own; `systems/map-ai` carries out what the map's author
  wrote and keeps the existing settlement going. `systems/ai-shared` serves both, so it never starts an
  expansion or a campaign.
- `AiControl` marks a machine seat, not a running controller. Ask `computerModuleRuns`,
  `computerControllerRuns` or `mapAiRuns`: the map's master switch must stop every module, a new one too.
- A planner command names its `decisionSource`. Without one it still applies after its controller was
  switched off.
- The computer player knows the static map, the seats' starts and the map scripts. Another seat's units and
  buildings it reads through its own sight (as `sightOf` gates it) or its saved memory
  (`computer-player/knowledge/intel/`), never by a raw world query. The scripted map AI sees everything.
- Maps rely on what [`MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md#what-a-plan-promises) promises of
  `systems/map-ai`; the rest of its behavior is free to change.
