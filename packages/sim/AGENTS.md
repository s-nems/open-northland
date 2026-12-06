# Simulation package contract

`packages/sim` is a deterministic, headless rules engine. The root
[`AGENTS.md`](../../AGENTS.md) applies in full.

## Purity and state

- No DOM, Web APIs, Node I/O, Pixi, app, or render imports.
- No `Math.random`, wall-clock time, locale-sensitive behavior, or gameplay state in module globals.
  Content- or world-keyed memo caches are allowed only when they cannot change simulation results.
- Random choices use the seeded `Rng` owned by `Simulation`.
- Simulation state uses `Fixed` values created through `fx.*`. Float math is acceptable only for a
  local calculation that is converted without accumulating float state and is proven deterministic.
- A `World` owns its component stores. `new World()` and `new Simulation()` are complete isolated
  resets; never add a global clearing ritual.
- Component values form an ownership tree: mint each payload fresh, never stamp a shared module
  constant or an object another component already holds. Save export rejects the alias, because a
  restore would fork it into disconnected copies.
- A component name is unique per process and identifies the store in save files, so `defineComponent`
  belongs at module scope and throws on a second call with the same name.

External callers mutate a running simulation only through serializable commands. Systems mutate the
world during `step()`. Authored scenes and fixtures may assemble pre-tick-zero state directly.
Every in-place component mutation acquires the value through `World.mut`/`tryMut`; `get`/`tryGet`
return read-only views, and defeating them with a cast breaks snapshot and derived-cache
invalidation. In a hot loop, read first and acquire `mut` only when a field actually changes, so
version keys do not churn on idle entities. Clear an optional field by assigning `undefined`, typed
`field?: T | undefined`, never `delete`: a deleted key drops the value into V8's slow dictionary mode,
and the hash, digest, save and snapshot walks read an `undefined` key as absent.

Snapshots are detached plain-data read views. Do not expose live component objects through a read
seam or read presentation state back into sim logic. `Simulation.snapshotDeltas()` streams per tick,
cloned off the live world, each touched entity's written components and the names it lost, and
`SnapshotMirror` patches its entities from them, keeping an untouched entity's object and an unwritten
component's clone; a mirror snapshot's entity list is edited in place per delta, and a component added
to a held entity lands last in its record, so read components by name. `indexesOf(snapshot)` serves
the views a consumer registers as a `SnapshotIndexSpec` (kind lists, groups, counts, the position
buckets), maintained by the mirror from the same edits and built by one walk for a snapshot taken off
the sim; the lists it hands out are live and ascending by id. A spec declares the components it places
an entity by (`reads`, value or presence), so a change that wrote none of them only swaps the entity's
object; an undeclared read leaves the view stale, which `verifyIndexes` reports. A component defined
with `simOnly` (sim bookkeeping no snapshot reader needs) stays out of snapshots, deltas and the mirror,
and so do the record fields named in `simOnlyFields`; saves, the state hash and the sync digest keep
them. A snapshot reader that needs one drops its flag or field.

## Ordering

World queries use deterministic per-world insertion order. Canonicalize a decision when iteration
order selects a winner, changes a first-found mutation, or affects serialized output. Use ascending
entity id or an explicit tuple such as `(distance, id)`.

Do not sort membership checks, commutative sums, or loops whose result cannot change with order.
Unnecessary canonicalization costs time and hides the actual invariant.

`systems/schedule.ts` is the one tick schedule. A change in order is a behavior change and needs a
test for the required relationship.

## Fixed point

- Keep units visible in names and comments.
- Use the integer helpers in `core/fixed.ts`; do not cast a number to `Fixed`.
- Check multiplication and distance calculations against the safe integer range.
- Convert between visual cells and half-cell nodes only through `nav/halfcell.ts`.

## Action pace

`ActionPace` holds an entity's pace per activity (walk, attack, work) in percent. A step, a swing, a
work atomic and a craft batch read it once as they start and keep it to their end; nothing re-times an
action in flight. A feature that changes how fast something acts writes that component, never a
duration at a call site. `actionPacePct` is the one reader: it also takes off what a condition on the
body costs it (frost), so such a condition slows all three without writing the component. Wildlife on
`MoveSpeed` walks outside the pace.

- Every atomic starts through `addCurrentAtomic`, which scales its `duration` and keeps the unpaced
  ticks as `clipTicks`. `atomicActivity` maps an effect kind to its activity; a kind it leaves out
  starts at its clip's length. Code that re-arms a running atomic in place sets both fields again: through
  `paceAtomic` for a paced kind, or by clearing `clipTicks` with the new `duration`.
- A running action has two clocks: its own ticks and its clip's (`clipClockAt`). Clip events (blows,
  lunges, need, stock and sound events) are authored on the clip's clock and fire on the action tick
  whose clock reaches them, so each fires once per playthrough at any pace. A new event reader takes the
  clip ticks a tick plays, never `elapsed` as a frame; the due-tick schedulers map back with
  `actionTickAtClipTick`.
- A walker's pace scales its step cost last, above the original's floor of three ticks.
- Whatever an action pays per playthrough or per step follows its pace in real time: experience per
  blow, stroke and batch, clip need events, gear wear. A feature that writes `ActionPace` decides
  whether that is wanted.
- Still outside the pace: deck archers, shelter fire, a war vehicle's shot, vehicle travel, and a
  creature walking a constant distance per tick (wildlife without a step period, or `MoveSpeed`), each
  timed by its own clock. A look with no clip of its own for a paced atomic draws its generic acting
  strip unpaced.

## Scale

Per-tick work must scale with active work, never all entity pairs. Reuse:

- memoized content indexes for type lookup;
- `NodeBuckets` and canonical candidate lists for spatial search;
- dormancy or generation checks for provably unchanged work;
- `World.canonicalQuery(...)` for a component query in ascending id, and `World.canonicalEntities()`
  for every alive entity, when a shared canonical list is actually required.

The tick is one synchronous function: no workers, shared memory, async or parallel sections inside
the sim, ever. Parallelism can make state depend on core count, which desyncs multiplayer.

A group order starts every member moving in the tick it applies: cut its path cost with cheaper
searches, never by rationing its path requests across ticks.

Never mutate a shared cached list or empty sentinel; copy it first. Neither is frozen: once a frozen
array reaches a `for...of` site, that site allocates an iterator result per element for every array it
walks. `readonly` types are the guard, and `verifyCaches` reports an edit to a list it re-derives. Measure system scaling with `npm run bench:sim` (synthetic world,
isolated axes) or `npm run bench:map` (a real decoded map, reported as a growth curve); timing stays in
the caller through `Simulation.setInstrument`, never in sim source.

## Tests and goldens

- Add the narrowest unit or integration test that proves the rule, in the file that already covers
  the system. One test per rule, not per branch, tick count or threshold.
- Use a headless scenario for a multi-system player action, stepping the fewest ticks that show it.
- Determinism is owned by the hygiene scan, the fuzz suite and the goldens; a system test does not
  repeat a run to prove it.
- Treat state hashes and atomic traces as behavior contracts. Do not update them during a refactor.

The hygiene suite enforces the import and nondeterminism boundary. Normal changes run
`npm run check`, `npm run build`, and `npm test` from the repository root.

## Source layout

- `simulation.ts`: simulation facade and public read seams
- `core/`: deterministic primitives, commands, events, RNG, and fixed point
- `ecs/`: world and component storage
- `components/`: plain component definitions behind the `components/index.ts` barrel; `ai/` holds
  controller identity and saved state, `economy/` buildings and stock, `missions/` what a map script
  writes and shows, `players/` per-player tables
- `systems/`: behavior by folder, plus `schedule.ts`; `systems/missions/AGENTS.md` adds the mission
  engine's own rules
- `nav/`: half-cell conversion, terrain graphs, and routing
- `replay/`: command replay and divergence tools
- `save/`: the persisted SaveGame format, its export, and its validated restore path; the header
  keeps the caller's map identity (`mapId`, `subMapId`, `mapRulesFingerprint`) opaque, and a save
  that records a rules fingerprint restores only onto a world given the same
- `inspect/`: snapshots, hashes, and state diagnostics
- `harness/`: scenarios, population helpers, and invariants

`systems/` folders:

| Folders | Own |
| --- | --- |
| `command`, `orders` | applying player commands; queued unit orders |
| `settlers` | the settler planner, its drives, targets and atomic actions |
| `economy`, `stores`, `trade` | construction, production, hauling and ground goods; stock and workers; trade routes |
| `conflict`, `defence`, `palisades` | combat, hunting and diplomacy; tower and shelter manning; walls and gates |
| `movement`, `vehicles`, `signposts`, `roads` | walking, groups and herds; carts and ships; signpost reach; road sites |
| `footprint`, `landscape`, `spatial`, `vision` | blocked cells and placement; landscape objects; spatial indexes; fog |
| `lifecycle`, `family`, `social`, `progression`, `equipment`, `assistant` | needs, ageing and death; households; gossip; experience and unlocks; gear; builder assistant |
| `spawn`, `livestock`, `wildlife`, `chests` | entity creation; farm animals; wild animals; chests |
| `missions`, `match` | map scripts and goals; match goals, standing and teardown |
| `computer-player`, `map-ai`, `ai-shared` | see AI ownership below |
| `map-escalation` | a map's modules (`ctx.mapModules`): the siege's attacks spawned at a keep, sea landings, an attack's aim past a fallen headquarters, the growing guard, gear steps, lost catapults raised again, the fortress's builders, carting porters and tower archers kept up |
| `readviews` | content read views shared across systems; `people/` reads what a settler plays and is |

A building stands as a look, a row of `content.buildingLooks`; it carries no tribe. A rule that depends
on which house a building stands as (its footprint, hit points, stages, nation) reads it through the
accessors of `systems/readviews/house.ts` and `systems/footprint/geometry.ts`, never through the
`Building` fields; only placement, the destroyed event, a script's re-placement and the seat-tribe
handover write or copy those fields. The look's set nation answers the house's own rules (permission,
bow, in-house programs, the recipe gate while no worker is bound). A house of a set every nation shares
has none: its build and upgrade permission asks the nations its owner builds, and every other rule reads
it as nation-less, since the pipeline keeps workers, recipes, stock, shelter, vehicles and collect
actions out of such sets. The worker's tribe answers a yard's vehicle and equipping. A seat starts the
looks `startableHouses` lists for a nation it builds, and the placement probe takes that look; a test
or scene literal names a house by tribe through `placingHouse` (a command) or `standingHouse` (a
component).

A settler's content lookups (atomics, clips, job-bound weapon rows) key by the job it is played as: a
`SettlerIdentity`, minted only by `settlerIdentity` for a settler and `playedIdentity` for a job a caller
names (`systems/readviews/people/`). What a settler is (fighter, soldier, hero, monster, its stage, a man
without a trade) is asked of the settler through that folder's accessors, and what it fights with through
`armedWith` (`systems/conflict/weapons.ts`); `Settler.jobType` is read directly for the trade it works.

A person without a trade stores the civilian, whatever its stage or sex: the stage is `Age.stage`, present
only before grown, and the sex the `Female` marker. A man made of no profession (the spawn's idle job, a
map's man of no people) stores none, and is grown and a man. The job a civilian is played as folds both in (the
IR's `plays` lane). A rule keyed by the job a person holds (its allowed atomics, needs, the vehicles it may
board) reads `personJobOf`, the trade at its stage and sex; growing up moves `Age.stage` on and removes
`Age`, never writing the trade, and reports to the trade logs as a change of played job does.

Every hero stores the hero profession. The `Hero` component (`heroes[].typeId`) names which hero he is;
the spawn stamps it with the profession, nothing removes it, and `isHero` reads it. `personJobOf` and
the job he is played as fold in the job his hero is played as, so his gear, atomics and voice keep that
job's rows. A heroine's `Female` comes from her hero's row.

A monster stores no profession. The `Monster` component (`species[].typeId`) names its species; the spawn
stamps it, nothing removes it, and `isMonster` reads it. A person of a monster tribe always holds one. The
rows a monster reads (atomics, clips, weapon rows, voice and look) are the rows of the job its species is
played as, which `personJobOf` and `settlerIdentity` fold in; a rule keyed by the rows of a person's own
trade without its stage, sex or hero reads `heldJobOf`. What a monster is comes from its species' row:
`fights` makes it a fighter and counts it as a soldier, `hitpoints`, `startsInAttack` and `hide` are its
pool, start stance and armour column. A monster takes no trade, post or marriage; a reader that weighs a
person by his trade (gossip, the computer's workforce) weighs it as the job its species is played as.

A person's `Settler.membership` is `seat` for one of his seat's own people, whatever nation the seat
plays, and absent for one pinned to the people he was made as. The spawn writes it from its command
(pinned when the command names none), a hero and a monster are pinned whatever it says, and a newborn
takes his mother's; nothing changes it. A seat's change of nation before the game moves only its `seat`
people (the app's world build); a re-tribed seat's handover rule (`missions/results/seat-tribes.ts`)
reads the person's people alone, pinned or not, and is the one writer of a person's tribe after he is
made (`setSettlerTribe`).

A soldier stores the soldier's profession whatever he holds; the good in his weapon slot decides the class
he is played as (the IR's `plays` lane) and is the one stored fact of what he holds. What anyone fights
with is derived (`armedWith`): the row of the held good that binds the job he is played as, else his
tribe's natural weapon, that job's row or fists. A weapon is taken up or laid down through
`wieldWeaponGood` and `unwieldWeapon` (`systems/settlers/atomics/effects/goods/weapon-class.ts`); a change
of class releases his post and runs `applyRearm`, the side effects a trade change has for a played job. A
post names a profession and, for a soldier class, its weapon good (`WorkerPost`, `core/content-index/`),
and a soldier takes it by the class he is played as. Permission and discovery know the profession alone;
a script line names a class by the profession and its weapon good.

`test/` mirrors `src/`: system tests live in `test/systems/<system>/` and its subfolders (a
`missions/results/` executor's test sits in `test/systems/missions/results/`), a large suite splits into
`<name>.test.ts` plus `<name>/*.cases.ts`, and shared helpers go to `test/fixtures/`.

Prefer the tree itself over expanding this into a file-by-file inventory.

## AI ownership

`systems/computer-player` owns autonomous strategy. `systems/map-ai` owns authored tasks and
maintenance of the existing settlement. `systems/ai-shared` holds behavior used by both, without
starting autonomous expansion or campaigns. `AiControl` is machine-player identity, not proof that
either controller may run. The computer master permission gates every autonomous module, including
new ones; module permissions cannot override it. Map task soldiers have one active assignment.
Planner commands name their decision source so disabling a controller and diagnosing an order do
not depend on guessing its origin from command kind. Of `systems/map-ai`, maps rely only on what
`docs/formats/MAP-FORMAT.md` "What a plan promises" states; the rest is free to change.

A computer seat reads other players' in-game state only through its own sight and its saved memory
(`computer-player/knowledge/`); the static map, the seats' starts and the map scripts are known to it.
A new computer-player read of another seat's entities goes through those seams, never a raw world
query. The scripted map AI keeps its own reads.

`computer-player/colony/` owns a seat's colonies over the sea. The rest of the computer player runs the
home settlement: it reads its own seat through `ai-shared/home-roster.ts` and `computer-player/home-stock.ts`
and the ships its colonies are owed through `colony/sea/fleet.ts`, Biome refuses the bare rosters and
`seatStockOf` in its folder, and a read of another seat or of everything a seat holds asks for
`everyBuildingOf` or `everySettlerOf` by name.

Map AI, computer player, and common unit rules must remain distinct in names, state, tests and debug
output. `systems/map-escalation` spawns, equips and
ships: an attack's men belong to a raider seat but stand off its scripted handler's list, and the
escalation alone orders them, as that seat's map-AI orders: an attack-move onto their seat's aim.
The guard it refills, the tower archers it posts and the catapults it raises again are posted and
crewed by the fortress seat's own program, which keeps a tower's escalation crew on the wall, and
the builders and porters it keeps work through that seat's map-AI town pass and the settlers'
planner. It never orders a computer seat's people.
