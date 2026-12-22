# Measuring performance

Run benchmarks on an idle machine, without tests, builds or other benchmarks. Discard reports marked
untrustworthy and rerun. Profiled timings include overhead: never use them as comparison baselines.

| Question | Tool |
| --- | --- |
| What costs time as a settlement grows? | `npm run bench:map` |
| How do the computer seats play: economy, army, losses, score? | `npm run bench:map` ([seat statistics](#seat-statistics)) |
| Which function costs CPU time? | `npm run bench:profile` |
| Which function allocates memory? | `ON_BENCH_PROFILE=alloc npm run bench:profile` |
| How often is each function called per tick? | `ON_BENCH_PROFILE=calls npm run bench:profile` |
| How does cost scale with settlers/fighters? | `npm run bench:sim` |
| Did a change make the same world slower? | `npm run bench:compare` |
| Is checkout B faster than checkout A on a shared machine? | `npm run bench:pair` |
| Does a restored world match continuous play? | `npm run bench:parity` |
| Is a live frame limited by simulation or rendering? | `?debug=profile` and `await window.__opennorthland.perf()` |
| How does a checkpoint render at different speeds/zooms? | `npm run bench:browser` |
| What costs GPU time? | `npm run bench:gpu` |
| What does each graphics setting cost on the GPU? | `npm run bench:gpu-settings` |
| What does the HUD cost the main thread and the compositor? | `npm run bench:hud` |
| How smoothly does the map editor's view draw a large map, and how fast does it answer? | `npm run bench:editor` |
| How much JavaScript does each entry load? | Size table from `npm run build` |

## Simulation benchmarks

These run plain Node over compiled packages, without a test runner. `bench:sim`, `bench:map` and
`bench:profile` rebuild first. `bench:compare` only reads reports.

### Real maps

```bash
npm run bench:map
ON_BENCH_MAP=magiczny_las ON_BENCH_TICKS=50000 npm run bench:map
ON_BENCH_SESSION='?map=piec_dolin&player=observer&difficulty=0:hard,1:hard&computer=0,1&seed=144792704&weathermode=map' npm run bench:map
```

Requires generated content; `ON_CONTENT_DIR` selects another directory. The benchmark uses the
same map world builder and seat rules as the browser, including the map's reserved AI seats.

| Variable | Meaning |
| --- | --- |
| `ON_BENCH_SESSION` | A browser URL or its query, parsed as the `?map=` entry parses it; replaces the map, seat, seed, tribe and rule knobs below, which must then be unset. Fog defaults to `classic`, seed to 7 |
| `ON_BENCH_MAP` | Map id; default `magiczny_las` |
| `ON_BENCH_SEATS` | Computer seats: count `n` means `0..n-1` (default 6); a comma list names seats; `n,` selects only seat `n` |
| `ON_BENCH_SEED` | Seed; default 7 |
| `ON_BENCH_TRIBES` | Seat/tribe pairs, e.g. `0:4,1:2`; unset keeps map tribes |
| `ON_BENCH_PROGRESSION`, `ON_BENCH_NEEDS` | `on`/`off`; unset keeps map rules |
| `ON_BENCH_TICKS` | Measured ticks; default 20000 |
| `ON_BENCH_WARMUP`, `ON_BENCH_WINDOWS` | Unmeasured warm-up and report segments |
| `ON_BENCH_SYNC_DIGEST` | Include per-tick network digest cost |
| `ON_BENCH_ASSERTS=on` | Enable fixed-point overflow checks; default off, matching production |
| `ON_BENCH_JSON` | Report destination; default under `bench-out/` |
| `ON_BENCH_HEAP=retained` | Force a full GC before the first window and at each window end, outside the timings and the CPU and allocation counters, and report the heap and array buffers that survive it; the forced collections change later windows' GC columns |
| `ON_BENCH_MARCH_TICK` | Absolute tick a player's group attack-move applies on: `ON_BENCH_MARCH_COUNT` fighters (default 300; `0` is the control run without the order) of `ON_BENCH_MARCH_SEAT` (default the seat with most fighters) sent to `ON_BENCH_MARCH_TARGET` (`hx,hy`; default the farthest headquarters of a seat at war with it); `ON_BENCH_MARCH_SPAWN` fighters (default 0) join that army from `ON_BENCH_MARCH_SPAWN_LEAD` ticks (default 300) before the order, copying its fighters' class, weapon, armor and worn equipment; prints before, order, wake (the first 50 ticks of the march), march (`ON_BENCH_MARCH_PHASE` ticks, default 1500) and after phases |

Reports include system mean/median/p95/max, the tick mean (the fast-forward throughput) and quantiles, entity counts, GC pauses, heap/RSS and
the ten slowest ticks. Rank occasional work by its mean: a system's median can be zero despite real cost.

| Metric | Meaning |
| --- | --- |
| `cpuMsPerTick` | Main-thread CPU time (user + system) per tick, per window and whole run, read at window bounds. Moves less with machine load than the wall tick; includes the harness hooks, excludes GC on helper threads |
| `allocKbPerTick` | V8 KiB allocated per tick, per window and whole run, from the isolate's cumulative counter. Nearly load-independent; the target for allocation and GC work. `null` (`n/a`) on a runtime whose V8 lacks the counter |
| `heapUsedMb` | V8 heap in use at a window end, garbage included: it moves with when the last GC ran |
| `retainedHeapMb` | With `ON_BENCH_HEAP=retained`: V8 heap after a full GC at a window end (`kept MB`), and `retainedHeapMbAtStart` before the first window. The plain-object share of what the world keeps alive; typed arrays keep their contents outside it |
| `retainedBuffersMb` | With `ON_BENCH_HEAP=retained`: array-buffer backing stores outside the V8 heap after the same GC (`kept buf`), less the per-tick timing samples, and `retainedBuffersMbAtStart` before the first window. The typed-array share of the world; it also counts any other probe's buffers (`ON_BENCH_MIRROR`) and Node's small Buffer pool. Heap plus buffers is the retained total the summary line prints |
| `rssMb` | Process resident set at a window end. Includes the timing samples, 8 bytes per system per measured tick, allocated before the first window |

### Seat statistics

After the measured ticks `bench:map` reads every computer seat's statistics off the history the sim
samples once a game minute, so collecting them costs no measured tick. The report ends with one table
per checkpoint, a row per seat: adults, the women among them, children, idle men, soldiers, housed
families over family places, buildings, technologies, the score (`mil` + `eco` + `set`, the parts the
statistics window draws), enemy soldiers killed, enemy buildings razed, own buildings lost and own
dead. After the last table each seat gets its army by weapon and armor with mean fight points, its six
most produced goods with produced and consumed per minute over the last 10 game minutes and the stock,
each producing building type with its standing count and the lowest, mean and highest units a
building made per game minute since it last became standing, so an upgraded building is rated on its
current tier alone (one under upgrade, or standing under five minutes at the end, is left out), with
the ones left without a worker or stopped by a full shelf, the goods that changed players (units by
good a trade agreement paid its traders and took from them, and units its people took out of and put
into a store another player shares), and its dead by cause, kills by kind and buildings razed and lost
by type. The JSON report's `players` field holds all of it per checkpoint, every good and building
type included.

| Variable | Meaning |
| --- | --- |
| `ON_BENCH_STATS=off` | Skip the statistics |
| `ON_BENCH_STATS_MINUTES` | Game minutes to add a checkpoint at, e.g. `10,20,30`; the run's end always prints. A minute past the run's last tick is refused before the run |
| `ON_BENCH_STATS_DUMP` | Directory each seat's whole history, score per sample, ledger of counters and goods flows, death log and war ledger are written to as `seat-<n>.json` |

A sample reads each seat's stock off the incremental stock ledger the computer seats plan from. In a
game with no computer seat the first sample creates it, and it follows every stock change from then on.
On `boso_przez_swiat` with no computer seats (16 seats, 1200 settlers, 236 buildings, 10000 ticks after
1000 of warm-up, three `bench:pair` repeats on a loaded machine) that costs 0.010 ms per tick
(`computerPlayer` 0.009 -> 0.019 ms), inside the tick mean's run spread of -2.5%..+2.6%. Folding every
seat's stock from scratch at the sample instead costs 4.5 to 6.8 ms on each sample tick.

The sample walks each seat's people and buildings once a game minute. On `magiczny_las` with its six
players as hard computer seats beside the map's reserved AI seat (seed 7, 302400 ticks from the start in 21
windows of 20 game minutes, one `bench:map` run on an idle machine, trust clean) the `statistics` system
costs 0.008 ms per tick over the run, 0.07% of the 11.1 ms tick mean, and tops 97 of the ticks over
twice the median. A sample tick, taken as the system's mean less its median times 720, costs 0.4 ms
over the first 20 minutes (678 settlers and 111 buildings at the window's end), 2.7 ms at 140 minutes
(3430 and 500), 7.4 ms at 280 minutes (7670 and 292) and 13.9 ms at 420 minutes (14003 and 294), about
a microsecond per person; the heaviest one took 17.5 ms in a window whose tick mean is 23.2 ms. One
sample in twenty seals a history page, and from minute 380 that seal merges two old pages. The
heaviest sample tick lies 3.8, 2.6 and 3.6 ms over the mean sample tick in the three windows with a
merge and 2.7 and 1.5 ms over it in the two windows before, so the merge costs under about 2.5 ms.

A game minute is 720 ticks. To watch the seats through the first half hour:

```bash
ON_BENCH_TICKS=21600 ON_BENCH_STATS_MINUTES=10,20,30 npm run bench:map
```

### Profiles

```bash
npm run bench:profile
ON_BENCH_PROFILE=alloc npm run bench:profile
```

CPU mode writes `.cpuprofile` files and tables by function/file. Allocation mode writes `.heapprofile`
files and bytes per tick. Open them in DevTools or Speedscope as appropriate.

Both modes print each system's subtree cost (the system is the frame directly under the per-system
hook `runHooked`) with its five heaviest self functions.

| Variable | Effect |
| --- | --- |
| `ON_BENCH_PROFILE_SYSTEM=planner` | Narrow the self, total and file tables to one system's subtree; the system function's name, with or without its `System` ending |
| `ON_BENCH_ALLOC_INTERVAL` | Bytes between allocation samples; default 4096. Widen it for a run that allocates tens of gigabytes, whose profile is otherwise too large to write |
| `ON_BENCH_MIRROR=take` | Take each tick's snapshot delta as the app's worker does, so state kept only while snapshots are taken (walk legs) is profiled; `on` also applies it in the process |
| `ON_BENCH_PROFILE_FOCUS=get@component-store` | Split one function's total over the whole profile by its direct callers, by the caller that asks for it and by system. The part after `@` matches the source path. The asking caller is the first frame up the stack that spends under half of its own total in the focused function, so wrappers like `tryGet` or `cellOf` are passed through; the system frame ends the walk |

`ON_BENCH_PROFILE=calls` counts every call over the measured ticks with V8's precise coverage:
calls per tick per function, source-mapped, writing the full list as `.calls.json`
(`ON_BENCH_CALLS_TOP` rows printed, default 60). The counts are exact and load-independent, so they
show work repeated more often than needed and prove that a change removed it. Counting starts before
the warm-up and is reset after it, so only the measured ticks count. It deoptimizes every function as
it starts and keeps calls out of inlining: each call written in the source counts once, inlined or not,
and the counted ticks run many times slower than normal ones, so no timing is printed; keep
`ON_BENCH_TICKS` in the hundreds. `ON_BENCH_CALLS_BEFORE=<earlier .calls.json>` prints the functions
whose calls per tick changed most, matched by name and file so moved lines still match.

CPU mode also breaks single ticks down by function: for each of the `ON_BENCH_SPIKE_TICKS` ticks the
thread ran longest in (default 5, 0 turns it off) it prints the top functions by self and by total time
from the samples inside that one tick, and the heaviest call path. Each tick's line gives its measured
time, the sampled time, the sample count, the running time and the longest gap between two samples.
Running time counts each gap up to 1 ms, ten sampling intervals: a longer gap is time the scheduler
held the thread (a busy machine), charged to whatever function it was in, so ticks are ranked by
running time and a stalled tick does not enter the list. A `(garbage collector)` row is a GC pause.
The sim is deterministic, so a spike from a `bench:map` run recurs at the same tick: restore the
checkpoint before it and set `ON_BENCH_WARMUP` so the profiled ticks start shortly before the spike. A
slowest tick of `bench:map` that does not recur was the machine, not the sim.

### Checkpoints

```bash
ON_BENCH_CHECKPOINT=/tmp/late.checkpoint ON_BENCH_SKIP=40000 npm run bench:profile
```

The first run builds the world, skips ticks and saves it. Later runs restore it before measuring.
Warm-up still applies because restored caches are cold. Map, seed, the canonical session search
(seats, tribes, difficulty, rules), IR version and restored state hash must match. Without
`ON_BENCH_SESSION` or a per-field session knob, an existing checkpoint runs the session it was taken
under.

`ON_BENCH_CHECKPOINTS` saves extra checkpoints at absolute ticks. Writes are outside tick timings,
but their allocations affect GC measurements. Example:

```bash
export ON_BENCH_MAP=magiczny_las_12_players ON_BENCH_SEATS=0,1,2,3,4,5,7,8,9,10,11,12 \
  ON_BENCH_PROGRESSION=on ON_BENCH_NEEDS=on
ON_BENCH_TICKS=60000 ON_BENCH_WINDOWS=12 ON_BENCH_CHECKPOINT=bench-out/ml12.checkpoint \
  ON_BENCH_CHECKPOINTS=10000,20000,30000,40000,50000,60000 npm run bench:map
ON_BENCH_CHECKPOINT=bench-out/ml12.t50000.checkpoint npm run bench:profile
```

### Synthetic worlds and mirror diagnostics

`npm run bench:sim` supports `ON_BENCH_SETTLEMENTS`, `ON_BENCH_FIGHTERS`, `ON_BENCH_HUNTERS`,
`ON_BENCH_TICKS`, `ON_BENCH_WARMUP`, `ON_BENCH_WINDOWS` and `ON_BENCH_JSON`.
Hunters exercise both hare hunting and livestock fallback.

Real-map mirror controls:

| Variable | Effect |
| --- | --- |
| `ON_BENCH_MIRROR=on` | Time the worker seam as `serve.ts` pays it (delta take, event clones, facts, V8 serialization of the batch), deserialization, mirror/index application and size; check parity at each window end |
| `ON_BENCH_MIRROR=take` | Time only the worker's side: take, event clones, facts and serialization of each batch, with nothing deserialized or applied in the process, as the app keeps the mirror on another thread. No parity check |
| `ON_BENCH_MIRROR_BATCH` | Ticks per delta; default 1 |
| `ON_BENCH_MIRROR_SPLIT=on` | Measure each frame index reader against a bare mirror |
| `ON_BENCH_MIRROR_PARITY=on` | Vary deltas from 1–7 ticks and check indexes after each delta |
| `ON_BENCH_MIRROR_BREAKDOWN=on` | Report component writes, equal rewrites, bytes and changed fields |
| `ON_BENCH_MIRROR_DIGEST=on` | Include the worker truth digest and main-thread check; fail on mismatch |

These diagnostics allocate memory outside timed sections; that memory still affects GC columns.

## Restore parity and comparisons

`npm run bench:parity` uses the same map controls and checkpoint. It compares restored worlds against
continuous play: state hash every 50 ticks and sync digest every tick. Matching state hashes alone
are insufficient; different write order can still cause a network desync.

| Variable | Meaning |
| --- | --- |
| `ON_BENCH_TICKS` | Default 3000 |
| `ON_BENCH_PARITY_POINTS` | Evenly spaced restore points; default 12; also checks important link/AI ticks |
| `ON_BENCH_PARITY_AT` | Extra absolute restore ticks; one past the run's last tick is refused |
| `ON_BENCH_PARITY_FRESH=on` | Compare two fresh worlds instead |

A failure names the tick and, within 16 ticks after restore, the first differing digest component/entity.
To narrow a later failure, restore just before it with `ON_BENCH_PARITY_AT`; use `npm run diag -- diff`
for hash differences.

```bash
npm run bench:compare
npm run bench:compare -- before.json after.json
```

Without arguments, compares the two latest compatible reports in untracked `bench-out/`.
It rejects different worlds/report formats, including real-map runs of different canonical sessions,
and reports changed state hashes as behavior changes.

### Side-by-side pairs

```bash
ON_BENCH_CHECKPOINT=bench-out/late.t43200.checkpoint ON_BENCH_TICKS=2000 \
  ON_BENCH_WINDOWS=1 ON_BENCH_PAIR_LOAD=0.5 npm run bench:pair -- ../base-checkout . 3
ON_BENCH_TICKS=2000 ON_BENCH_WINDOWS=1 npm run bench:pair -- ../base-checkout . 3 \
  bench-out/fr.t60000.checkpoint bench-out/ml.t60000.checkpoint
```

Runs the `bench:map` program of checkout A and checkout B at the same time, as many repeats as the
third argument says (default 3), alternating which side launches first. Running both at once cancels
the machine drift that two sequential runs on a shared machine measure instead of the code. Nothing is
rebuilt: each checkout must have run `npx tsc --build`. Every `bench:map` knob in the environment
reaches both sides; both read this checkout's content (or `ON_CONTENT_DIR`) and the same checkpoint,
which must already exist. `ON_BENCH_JSON` and `ON_BENCH_CHECKPOINTS` are refused, since both sides
would write the same files. When one side fails, the other is stopped and the pair ends with that
side's error and log path.

Checkpoints after the repeats make a suite (`ON_BENCH_PAIR_CHECKPOINTS`, a comma list): the pair
runs at each in turn and ends with one row per checkpoint of median B/A tick mean, tick p99, CPU and
alloc, whether the states matched, and the geometric mean over the checkpoints. Without a session knob
each checkpoint's own session is passed to both sides, so a side whose build cannot read it from the
checkpoint still runs the same world.

Reports and logs land in `bench-out/pair/<name>/` as `r<repeat>-a.json` and `r<repeat>-b.json`, a
suite's under one `<n>-<checkpoint>/` directory each. The
summary prints each repeat's B/A ratio of tick mean, tick p99, CPU ms/tick, alloc KB/tick and, with
`ON_BENCH_HEAP=retained`, the retained heap and the retained total (heap plus array buffers) at the end, their median and
spread, the systems whose mean moved most in milliseconds with their B/A, and whether A and B ended in
the same state. Reports of different worlds, run lengths or
report formats are refused as `bench:compare` refuses them. Decide on the median, and only when it lies
outside the spread of a same-code pair.

| Variable | Meaning |
| --- | --- |
| `ON_BENCH_PAIR_NAME` | Output directory name under `bench-out/pair/`; default the start time. An existing non-empty directory is refused |
| `ON_BENCH_PAIR_LOAD` | Before each repeat, wait until the 1-minute load per CPU is below this; unset or `0` runs at once |
| `ON_BENCH_PAIR_LOAD_WAIT` | Longest wait for that load in seconds, default 600; the repeat then runs anyway and says so |

## Browser benchmark

Start a dev server in the checkpoint's checkout, then run:

```bash
npm run bench:browser -- bench-out/late.t100000.checkpoint http://127.0.0.1:5174 bench-out/browser 15
```

Arguments: checkpoint, origin, output directory (default `bench-out/browser`), seconds per window
(default 15). The probe verifies checkout/content and restores the checkpoint hash before each window.
It uses muted headed Chromium at 1440×900 and device scale 1 ([browser and window](#browser-and-window)),
fullscreen off, no frame cap and five seconds of warm-up, with the pointer resting over the middle of
the world so each window pays the hover the same way. Input is blocked while measuring. Audio runs as in a player's game: Chromium stays muted but may
start audio without a gesture, a press of Shift (a modifier the game only tracks while held, so it selects
and orders nothing) starts the sound driver after each restore, and each window reports the frames it
decided as `audioFrames`. `bench:gpu` does the same with sound on.

| Variable | Effect |
| --- | --- |
| `ON_BENCH_BROWSER_MODE` | `baseline`, `profile` or default `all` |
| `ON_BENCH_BROWSER_WINDOWS` | Override baseline windows, e.g. `dense:3,wide:0`; cameras: `dense`, `zoom07`, `zoom05`, `wide`, `empty`; also the [moving and panning windows](#moving-and-panning-windows) |
| `ON_BENCH_BROWSER_FILTER` | Art filter: `off` (enhanced sampling off), `xbr` (default), `xbrz`, `superxbr` or `mmpx`; every other graphics setting stays at its default |
| `ON_BENCH_BROWSER_RENDER_SCALE` | Backing-resolution multiplier, 0.5 to 2; default 1 |
| `ON_BENCH_BROWSER_DETAIL` | `automatic` (default) drops detail as the view zooms out; `full` draws everything at every zoom. `bench:browser-shots` reads it too |
| `ON_BENCH_BROWSER_PROFILE_VIEWS` | Diagnostic views; default dense and wide at ×3 |
| `ON_BENCH_BROWSER_CPU_THROTTLE` | DevTools main-thread slowdown; workers are not throttled |
| `ON_BENCH_BROWSER_SEAT` | Watch a seat with its fog and HUD |
| `ON_BENCH_BROWSER_WORKER_PROFILE=1` | Profile the worker per baseline window; use a separate unprofiled run for timings |

The default matrix covers dense views paused and at ×1/×3/×10, wide views paused and at ×3/×10,
zoom 0.7/0.5 at ×3, an empty view and a repeated dense ×3 window.

`report.md` tabulates each window's RAF quantiles, delivered speed, app CPU per frame, sim time per
tick and WebGL calls under a header naming the adapter, device scale, art filter and render scale. A
second table lists each window's frames over 50 ms, its five longest frames with the second they fell
in, and the textures it uploaded. `report.json` includes RAF quantiles, performance metrics,
WebGL calls/uploads, camera, canvas, ticks, hardware and errors. Screenshots identify each view.
Diagnostic runs add CPU/allocation/GPU profiles; their timings include instrumentation overhead.

Periodic hitches, such as the minimap's object rebake every 4 s while objects change, show in the
second table of long windows over a watched seat:

```bash
ON_BENCH_BROWSER_WINDOWS=dense:3 ON_BENCH_BROWSER_SEAT=0 npm run bench:browser -- <checkpoint> <origin> <out> 30
```

### Moving and panning windows

`dense-move` and `wide-move` frame the dense and wide views while the real pointer travels a Lissajous
curve over the middle of the world at a mean 60 px/s, sending a move every 8 ms, which the browser
coalesces to one per frame. Pointer moves reach the game; keys, wheel and buttons stay blocked. Each
window's `pointerMoves` in `report.json` counts the moves the game received, none in a window at rest.
Read `dense-move-x3` against `dense-x3` for what pointer movement costs, such as the scene hit test.

`first-pan` measures from the restore on, without warm-up and for 10 s whatever the window length, while
the camera pans one lap of an ellipse from the dense view at 900 px/s (the arrow keys' rate at scroll
speed 1): the first uploads and first-use hitches of a session land in it. Read its spikes row.

Hidden tabs, camera/canvas drift and browser errors invalidate windows and fail the command.
One-minute OS load per CPU above 1.5 at either boundary also invalidates a window. Platforms without
load averages mark that check unavailable. Passing these checks alone does not prove an idle machine.
Failures retain completed results before closing the browser.

### Browser and window

`bench:browser`, `bench:gpu`, `bench:hud` and `bench:browser-shots` share these:

| Variable | Effect |
| --- | --- |
| `ON_BENCH_VIEWPORT` | Window as `WxH`; default `1440x900`. Numbers compare only at one size; `1920x1080` is the players' resolution |
| `ON_BENCH_DEVICE_SCALE` | Device pixel ratio; default 1; `2` measures a Retina display |
| `ON_BENCH_WINDOW_POSITION` | `x,y` screen position of a headed browser window, to keep it on a display nobody works on; a covered window keeps its frame rate, a minimized one does not |
| `ON_BENCH_CDP` | DevTools endpoint, e.g. `http://127.0.0.1:9333`, of a running Chromium to drive instead of launching Playwright's |

A browser reached over CDP keeps the flags and window position it started with, so start it windowed
with a fresh profile, `--mute-audio`, `--autoplay-policy=no-user-gesture-required` and
`--enable-automation`, plus the ANGLE backend to measure (`--use-gl=angle --use-angle=d3d11` for Windows
Chrome driven from WSL). `--enable-automation` sets `navigator.webdriver` as a Playwright launch does;
without it the menu fetches the live news feed and its console error voids the run. Add
`--disable-back-forward-cache`, as a Playwright launch does: otherwise each page a run navigates away from
stays on the renderer heap. The browser's load is
outside the load gate's host, which then reads only the dev server and the script; the report says so
and names the browser version and endpoint beside the adapter. Over CDP, `ON_BENCH_VIEWPORT` is emulated
on the page rather than applied to the window, so the page renders at `WxH` whatever the window's frame
shows.

### Reading frame metrics

| Metric | Meaning |
| --- | --- |
| `perf().frame` | Recent exponential moving averages |
| `perf().window` | Whole-window means: CPU, receive, draw and world-renderer cost |
| `frame.simMs`, `window.simMsPerTick` | Worker simulation time |
| `frame.receiveMs`, `window.receiveMsPerTick` | Main-thread mirror update; Chromium also includes message deserialization |
| `window.batchesPerFrame`, `window.maxLeadTicks` | Messages received per frame and worker lead |
| `throughput.deliveredSpeed`, `droppedTicks` | Actual game speed and missed simulation ticks |
| `perf().frame.gpuMs` | RAF interval minus app CPU, including idle/vsync/compositor time; **not GPU execution time** |
| `perf().gpu.ms` | Actual WebGL timer span, averaged over half a second; null when the FPS counter is off |
| `perf().gpu.adapter` | WebGL renderer string |

Worker lead is bounded (`leadTickLimit`). A slow main thread reduces FPS and eventually game speed.
Pause before reading a stopped tick, and reject samples with `sampling.hidden`.
The GPU timer covers ground-wave rendering through the last inset, not DOM HUD compositing.

## GPU benchmark

```bash
npm run bench:gpu -- bench-out/late.t100000.checkpoint http://127.0.0.1:5174 bench-out/gpu 5 3
```

Arguments: checkpoint, origin, output directory (default `bench-out/gpu`), seconds per repeat
(default 5), repeats (default 3). Each scenario restores the checkpoint/settings, enables the FPS
counter, warms for three seconds and samples GPU time every half second. With a prescaled art filter it
then waits until no drawn page waits for its twin, up to 30 s; a window in which prescale passes ran
is void as `prescaling`, and the table lists the twins, their memory and the pages over budget.

Scenarios cover enhancements off/on, each magnifier at zoom 0.5/0.7/1/2, pause/×3, a selected settler
and portrait, groups of 10 and at least 50 settlers, rain, snow, sand, a thunderstorm, a blizzard and
clear weather, and zoom 0.35. Rain, sand, the blizzard and clear weather also run at zoom 0.5, where a
field draws more particles: `weather-<kind>-x3-z0.5` against `weather-clear-x3-z0.5`. `see-through-x3`
turns the see-through view on with its key (`revealToggle`, Tab) and reads against `on-x3`.
`ON_BENCH_GPU_SCENARIOS=panel-x3,on-x3` selects specific scenarios.

Framing scenarios:

| Scenario | Shows | Read against |
| --- | --- | --- |
| `coast-x3` | The shore waves nearest the densest town, kept inside the view, the view shifted towards the town | `coast-no-environmentMotion-x3`, the same view without the wave pass |
| `roads-hidden-paused`, `roads-hidden-off-paused` | The paused dense view with the road layer hidden, art filter xBR or off | `magnify-xbr-z1`, `magnify-off-z1` |
| `panel-hover-x3` | One selected settler's panel with the pointer over the middle of the world | `panel-x3` |
| `trade-x3` | The trade window of the nearest trader whose route joins two own houses, opened with clicks, with its house portraits | `panel-x3` |

A map without shore waves, or without a trader whose trade window opens, skips that view; `report.md`
says so under the table.

Toggle scenarios run at ×3 with every graphics setting on but one: `no-<setting>-x3` against `on-x3`,
and `-z0.5` twins at zoom 0.5, for soft shadows, enhanced water, environment motion, grounded buildings,
building damage, post-processing (`postFxEnabled`), sprite smoothing and the occlusion marks
(`occlusionFill`, `occlusionOutline`). Blood and bone fading show only
where fighting is, so `battle-no-blood-x3` and `battle-no-bonesFade-x3` read against `battle-x3`, framed
on the densest cluster of fighters holding a target (bone piles when nobody fights). `scale1.5-x3` and
`scale2-x3` set the render scale. At ×3 a setting that costs under a millisecond sits inside the
timer's clock-mode noise (below), so these scenarios give each setting's WebGL calls and texture uploads,
and the milliseconds only of costs as large as render scale; a setting's GPU milliseconds come from the
[per-setting loop](#per-setting-gpu-cost).

`report.md` has the summary; `report.json` has every repeat. The summary uses the lowest per-repeat
median and includes WebGL calls, selection/inset counts, adapter, and the settlers ghosted (hidden ones,
or every one under the see-through view) with the occluders that view faded, read from the last frame. Load, visibility and camera
checks apply here too. Missing supported GPU readings or incomplete selections fail the scenario.
Read milliseconds only from an idle machine; WebGL call counts remain useful under load.

### Per-setting GPU cost

```bash
npm run bench:gpu-settings -- bench-out/late.t100000.checkpoint http://127.0.0.1:5174 bench-out/gpu-settings 10
ON_BENCH_SETTINGS_ROWS=day-town-z1-control,day-town-z1-softShadows npm run bench:gpu-settings -- <checkpoint> <origin>
```

Arguments: checkpoint, origin, output directory (default `bench-out/gpu-settings`), cycles (default 10).
New cells of the cost basis in [GRAPHICS.md](GRAPHICS.md#cost-basis) come from it; older cells name the
GPU and tool they were read with.

1. Each session restores the checkpoint with every graphics option on and xBR, the FPS counter off so
   no timer query runs. Each view jumps the camera, runs ten seconds at ×3 so bakes and caches
   settle, pauses and waits 1.5 s.
2. Per row, one uncounted cycle, then per cycle the option on and off in turn, alternating which
   state comes first. After each change the page draws 30 real frames, hands the pages' sampling to
   GL (an uploaded page otherwise keeps the filter of its first upload) and, for a prescaled filter,
   waits until no drawn page waits for its twin.
3. Time one state: 15 unmeasured redraws, a 1x1 `gl.readPixels` to drain the GPU, 60 redraws with
   `gl.flush()` after each, a second `readPixels`. The wall-clock span over 60 is that state's
   milliseconds per frame. A redraw is the GPU half of a frame, replaying the last real frame's
   arguments: the scene light's light map, the shore waves' lift map every fifth redraw (play steps
   them 12 times a second, every fifth frame at the 60 fps cap, where the paused water clock holds
   them), the world into its texture while it composites, and the stage. The stage includes the
   pause's sepia wash, a screen-covering multiply quad play does not draw: it cancels in every cost,
   but a frame time carries it.
4. The cost is the median of the per-cycle on-minus-off differences, reported with their range. The
   `control` row sets nothing: its on and off give the view's frame time, its range the loop's noise.

| Session | Views | Rows (each on against off) |
| --- | --- | --- |
| `day` | densest town at zoom 1 and 0.5, the coast nearest it at zoom 1 | town: `xbr` against art filter off, and at zoom 1 `xbrz`, `superxbr`, `mmpx` against off; `softShadows`, `enhancedWater`, `environmentMotion`, `groundedBuildings`, `buildingDamage`, `postFx` (the vignette quad), `occlusionFill`, `occlusionOutline` (each with the other mark on), `seeThrough` (the see-through view, switched with its key). Coast: `environmentMotion` (the shore waves), `enhancedWater` |
| `night` (`?tint=484848`, the cycle's night step) | town at zoom 1 and 0.5 | `dayNight`: the lit night against the flat night grade |
| `rain`, `snow`, `sand`, `storm` (a thunderstorm), `blizzard` | town at zoom 1, and at zoom 0.5 only when named | `weather` |
| `smoothing-off`, `scale1.5`, `native-backing` | town at zoom 1 and 0.5, at zoom 1, at zoom 1 | `control` only. Sprite smoothing, render scale and backing density apply as a map starts, so these are separate loads read against the `day` session's control rows, not interleaved. Every other session's `auto` density upscales the world through the offscreen pass from a device scale of 1.5; `native-backing` draws every device pixel, so it pairs with `day` under `ON_BENCH_DEVICE_SCALE=2` and equals it at device scale 1 |

The zoom 0.5 weather views stay out of the default run to keep it short; name their rows to run them,
for example `ON_BENCH_SETTINGS_ROWS=rain-town-z0.5-control,rain-town-z0.5-weather`.

Row ids are `<session>-<view>-z<zoom>-<row>`. `report.md` lists each row's median on and off
milliseconds, cost and range, and the page's own script time per redraw in the on state (`on submit
ms`); `report.json` adds every cycle; each view leaves a screenshot and the report counts the shore
waves in the coast view and the settlers each view ghosts behind an occluder. Where the submit time nears the frame time, the loop waits on the CPU, not
the GPU, and a setting's GPU cost hides under it: compare a scaled session's control to see how much
GPU time the frame has. The loop measures drawing alone, not baking, uploads or the frame's CPU work;
the paused weather draws a still field. Blood and bone fading are CPU costs, read from
`bench:browser` and the battle views of `bench:gpu`.

Any loop that renders many frames between two `readPixels` must call `gl.flush()` once per frame, as
a real present does. Without it, ANGLE over Metal stacks the frames into one command buffer that runs
about 50% slower, and anything that switches the render target (a filter, Pixi's `useBackBuffer`)
breaks the stack up and looks like a saving it is not.
Time such a loop on the wall clock, from a drained GPU (`readPixels`) to a final drain, with enough
GPU work per frame that the CPU never waits on it. Timer queries do not fit a loop: one query around
it counts the GPU's idle gaps, and on Apple GPUs a query per frame overlaps the neighbouring frames' work
and grows along the run (about 4 ms at the first frame and 17-20 ms by the twentieth, where the
app's own meter read about 9 ms).

At ×3 on an Apple M2 Pro, `perf().gpu.ms` holds one of two clock modes for seconds at a time, about
3.5 ms apart in a dense view, so a setting that costs well under a millisecond only shows as a paired
on/off delta within one mode; the paused loop above is steadier for a per-setting cost. A Radeon
Vega 7 under ANGLE Direct3D 11 reads the same scenario at about 5 ms or 13 ms across repeats.

Playwright's default headless browser renders on SwiftShader, far below a real frame rate; launching
with `channel: 'chromium'` runs Chromium's new headless mode on the real GPU, which suits counts and
pixel captures of a probe that should not open a window.

## HUD benchmark

```bash
npm run bench:hud -- bench-out/late.t100000.checkpoint http://127.0.0.1:5174 bench-out/hud 5
ON_BENCH_VIEWPORT=1920x1080 ON_BENCH_HUD_TRACE=1 npm run bench:hud -- <checkpoint> <origin>
```

Arguments: checkpoint, origin, output directory (default `bench-out/hud`), seconds per window (default
5). Each scenario restores the checkpoint with every graphics setting at its default, watches one seat
over its own densest cluster, reaches its HUD state with the player's input (a click, a box drag, a
window's key) and measures at x3 with the pointer resting on the bottom bar. Scenarios: nothing open,
a settler or a building selected (and each again with the pointer over the world), the residents
window, the mission book, diplomacy, the construction window (and switching its tabs every 0.4 s), the
notices, 50 or more settlers selected (drawn at zoom 0.5, where they fit on screen, beside the empty
view at that zoom as its baseline), the pointer over the world, the mouse button pressed and
released every 0.25 s, the FPS counter and group numbers.

`report.md` lists the RAF interval's median, 95th percentile and maximum, and per rendered frame:
layouts and style recalculations with their milliseconds, script and task time, DOM mutations,
composited layers and their repaints, portrait insets and HUD nodes.
`report.json` adds the mutations by HUD class and the layers by owner and compositing reason. Counts
are robust to load; durations are not. The browser is the full Chromium build headless, on the GPU at
60 frames a second, unless `ON_BENCH_HUD_HEADED=1`: a headless page composites without presenting to a
display, so compositor and frame-pacing readings need the headed run (with `ON_BENCH_WINDOW_POSITION`).
The [browser and window](#browser-and-window) variables apply, `ON_BENCH_DEVICE_SCALE` and `ON_BENCH_CDP`
included; the report's header names the device scale and, over CDP, the endpoint.

| Variable | Effect |
| --- | --- |
| `ON_BENCH_HUD_SCENARIOS` | Comma-separated scenario ids |
| `ON_BENCH_HUD_SEAT` | The watched seat; default 0 |
| `ON_BENCH_HUD_TRACE=1` | A 3 s trace after each window: the renderer's frame phases, the compositor, raster and the GPU process per frame; `keep` also writes the whole trace as `<scenario>.trace.json` (about 100 MB) |
| `ON_BENCH_HUD_INVALIDATIONS=1` | The trace also names what restyles, relayouts and repaints (node, cause, script frame), with a census of running CSS animations |
| `ON_BENCH_HUD_PROFILE=1` | A CPU profile after each window, self time by source area and function |
| `ON_BENCH_HUD_AB_CSS` | A stylesheet traced interleaved without (A) and with (B) it, four rounds ABBA, each side's frame pacing, app frame cost and phases averaged: a pure style change measured in one session |

## Editor benchmark

```bash
npm run bench:editor -- wielka_kolonizacja_iii_1_0 http://127.0.0.1:5174 bench-out/editor 15
ON_BENCH_EDITOR_SIZE=source npm run bench:editor -- mroczny_swiat <origin>
```

Arguments: map id, origin, output directory (default `bench-out/editor`), seconds per window (default
15). It runs in `bench:browser`'s muted headed Chromium with the frame cap off. The
[browser and window](#browser-and-window) variables apply. It needs the workspace built
(`npx tsc --build`): constants and brush steps come from `packages/editor-ui/dist`.

The origin is this checkout's dev server or `vite preview` of its production build; the bench tells
them apart and checks either serves the current sources. Every part runs on both. On the dev server
each open loads the unbundled modules, page and world worker, which a player never pays: measure
opening on a build. `report.json` names the server in `server`, `report.md` in its header, and
`bench:editor-compare` flags two servers as another scenario.

```bash
npm run build --workspace @open-northland/app
(cd packages/app && npx vite preview --host 127.0.0.1 --port 5210 --strictPort)
ON_BENCH_EDITOR_PARTS=open npm run bench:editor -- wielka_kolonizacja_iii_1_0 http://127.0.0.1:5210
```

| Variable | Default and effect |
| --- | --- |
| `ON_BENCH_EDITOR_SIZE` | `650x650`. `WxH` mirrors the map out to that many cells; `source` keeps the shipped size. |
| `ON_BENCH_EDITOR_PARTS` | All. Comma-separated subset of `open`, `windows`, `unitEdit`, `strokes`, `placing`, `stages`, `undo`, `fill`, `check`, `typing`, `save`, `moves`, which run in that order. |
| `ON_BENCH_EDITOR_MOVES` | All. Comma-separated subset of the `moves` part's groups `view`, `objects`, `terrain`, `panels`. |
| `ON_BENCH_EDITOR_WINDOWS` | All windows. Comma-separated subset of the table below. |
| `ON_BENCH_EDITOR_PROFILE` | None. Comma-separated parts whose page thread a CPU profile records beside the report, the part's last page as `<part>.cpuprofile` and the pages it navigated away from as `<part>.page-<n>.cpuprofile`, and each worker the page starts, from its first module, as `<part>.worker-<n>-<script>.cpuprofile`; a worker that a worker starts is not recorded. A profiled run is marked not comparable. |
| `ON_BENCH_EDITOR_OPEN_TIMEOUT` | `180`. Seconds an open may take before the run fails; raise it for a 1500x1500 map. |
| `ON_BENCH_EDITOR_CPU_THROTTLE` | `1`. A rate that slows the page thread that many times through Chromium's `Emulation.setCPUThrottlingRate`, a weak machine's model. Chromium refuses it for workers, so the world builds and checks run at full speed: the settling table's "build" stays the machine's own. `report.json` keeps `cpuThrottle`, and `bench:editor-compare` names two rates as another scenario. Raise `ON_BENCH_EDITOR_OPEN_TIMEOUT` with it. |
| `ON_BENCH_EDITOR_LOAD_WAIT` | `0`. Seconds each part, window, stroke row and `moves` group may wait, before it measures, for the load gate (one-minute load per CPU at most 1.5) to pass, reading it every 5 s; it runs anyway after that and stays invalid if still loaded. `report.json` keeps every wait in `loadWait`, `report.md` their total. |

Mirroring reflects the source map with a period of twice its size. Seams join equal values. Node lanes,
objects, chests and fish mirror at node resolution. The script's units and families repeat in every
tile; its places and weather areas stay put. Lists stop at the format's caps. Up to 1500x1500, the
largest map side.

The windows run under a whole-map snowfall. Each one's RAF p95 has a 20 ms design target.

| Window | View |
| --- | --- |
| `wide` | Farthest zoom. |
| `wideHexes` | Farthest zoom, layers „Chodzenie i budowa” and „Właściciele”. |
| `takenHexes` | Those and „Zajęte hexy” at 35 %, the zoom with the most hexes drawn. |
| `closeHexes` | All three layers at 100 %. |
| `panWideHexes`, `panTakenHexes` | As `wideHexes` and `takenHexes`, panning 1.5 s each way. |
| `panWideHeights`, `panNumberedHeights` | „Wysokości” on, panning, at the farthest zoom and at 150 % where cells are numbered. |
| `panLabelZoom`, `panLabels` | Panning at 30 %, the farthest zoom „Podpisy” labels at, without it and with it. |

The other parts run under a clear sky.

| Part | Zoom | `report.md` gives | Design target |
| --- | --- | --- | --- |
| `unitEdit` | 100 % | Edit to the frame drawing the rebuilt world over seven moves of a building, in two rows: moved two nodes and back, documents whose world the worker keeps after the first move; then to nodes it stood on in no world before, each move a whole build (summary `unitEdit.newNodes`). Median, fastest, slowest. The first move of each is dropped. | median 300 ms |
| `strokes` | 30 % | Per row: stamps a second; page-thread stamp median, p95 and worst, as "stamp" (to the end of its region redraw) and "with frame" (to the next task); the first stamp apart; the drag's RAF p95; the stroke end's own task, time until the view is idle, and long tasks between. | stamp 8 ms; drag p95 33 ms |
| `placing` | 100 % | Page-thread time per „Postaw” click on Obiekty, from the press, which places, up to the next task, for 12 objects: the map's object count, median, slowest. The worker's rebuild is not counted. The first click is dropped. | median 8 ms |

The responsiveness parts time one real key or click each, from the event's time stamp to the frame
after the editor settles: its `idle()` (the view, the rebuilt world and the map's check caught up)
unless the row says otherwise. Each gives the page thread's long tasks (50 ms and over, the Long Tasks
API) inside that span and the longest. None has a design target.

| Part | Zoom | `report.md` gives |
| --- | --- | --- |
| `open` | 100 % | Two opens, each from its navigation, as the page counts it: to the status bar's first frame and to the first idle frame; long tasks in between; then, settled, the JS heap after a forced GC (`Runtime.getHeapUsage`). The summary keeps the first's heap. Then the last page's view is built anew three times in place, as a resize builds it, each timed from its edit to the first idle frame, with the heap after each: `open.rebuilt.grownMb` is what the rebuilds added to the open's heap, near 0 when a rebuild releases the view before it. The documents column counts the renderer process's documents, 1 when no page a run left stayed alive. A mirrored map's documents come through the bench's route, which adds their transfer. |
| `stages` | 100 % | Each stage opened by its digit in working order and back to Teren, six times: per stage the cold ms and long tasks, and the median, maximum and longest task of the five warm rounds. |
| `undo` | 30 % | Ctrl+Z and Ctrl+Y of a radius-12 „Podłoże” stroke, a radius-12 „Podnieś” stroke and a building moved two nodes, six each: median, slowest, the median until the view drew it without the rebuilt world, longest task. The first of each is dropped. |
| `fill` | 30 % | „Zaznacz”, Ctrl+A and „Wypełnij podłożem…” over the whole map: the dialog opening, the fill from „Wypełnij” until its progress dialog closed, and its Ctrl+Z. |
| `check` | 100 % | „Sprawdzenie” by its digit until its list stands, three times at rest, three right after a building moved two nodes and back (summary `check.after-a-unit-move`) and three right after it moved to new nodes: median, slowest, rows, long tasks. |
| `typing` | 100 % | Twenty letters typed into the Obiekty catalogue search, each followed by Backspace, 150 ms apart; key to the next frame: median, p95, slowest. The first key is dropped. |
| `save` | 100 % | Ctrl+S after a building moved, until the saver says saved: the copy's first save installs it in the library, the second updates it. Over CDP each run leaves its copy in that browser's library. |

The `moves` part drives the inputs the other parts leave out, in four groups, each opening the map
once. A row that clicks, presses a key or edits ("moment") is timed like the parts above, five times
unless it says otherwise, the first dropped; a key in a field is timed to the next frame. Beside its time
it gives the median of the page thread's task ms over each sample, every task counted. A drag, wheel
or hover row ("drag") times each pointer event on the page thread, from a capture listener on the window
to the end of its handlers and the microtasks after them (median, p95, slowest, the first dropped) and on
to the next task ("with frame"); it gives the page thread's task ms per event and per frame, every task
counted, the RAF p95, the longest task, and from the release the time to idle.

| Group | Zoom | Rows |
| --- | --- | --- |
| `view` | 100 % | The wheel a notch every 150 ms out to 20 %, in to 300 % and back to 100 %; four minimap clicks; a minimap drag of 30 moves; 2 s of hover, 120 moves, without and with „Chodzenie i budowa”, „Zajęte hexy” and „Właściciele”. |
| `objects` | 30 % | On Obiekty under „Zaznacz”, after a minimap jump to the building with the most landscape objects round it: that building selected by a click; a rectangle over the densest 600 x 360 px; a 150 x 90 px rectangle of landscape objects alone dragged four nodes, its Delete and Ctrl+Z; „Gumka” dragged across the dense rectangle and its Ctrl+Z, undone and redone. |
| `terrain` | 20 % | On Teren, „Zaznacz” dragged over 60 x 60 cells, the most the view beside the stage panel holds with room to spare, Ctrl+C, and the paste 40 nodes east and its Ctrl+Z, three times; a paste that asks first is timed from the answer. |
| `panels` | 100 % | Gracze: a player's detail opened, its „Nigdy nie umiera” switched. Reguły: the list's search typed in, the longest two of the first twelve rules opened by turns, a line added through the picker and removed, three times, and a number slot typed in. Teksty: the map's name typed in, the second language switched. A sub-map added through the top bar's map menu, then the main map and the sub-map shown by turns, each until the address names it and the view is idle. |

An edit's time to idle is mostly the world rebuilt in its worker and the map's check. For each edit row
whose span built a world or answered a check (the unit edit, a stroke's end, undo and redo, the fill,
the check, the saves and the `moves` moments), `report.md` adds a settling table from the page's
`settleTimings()` on the editor's debug handle, medians over the samples, ms from the input: when the
last world reached the view; the worker's build; the transit from the post to the answer but the build
(both structured copies, the hops and page tasks in the way); the page's reading of the documents
(lowering the script, taking the terrain's changes), its post, its read of the answer and its hand-over
to the view; when the last check answered, its post's page ms, and how many samples started the check
worker, which reads the whole map first. The summary keys `.worldAt`, `.worldBuild`, `.worldTransit`
and `.checkAt` carry the world's arrival, build and transit and the check's answer.

`report.json` carries `summary`, a flat map of every headline number (ms unless the key names its
unit, lower is faster). `npm run bench:editor-compare -- <before/report.json> <after/report.json>`
prints both with the ratio and a verdict, banded ±8 %, ±20 % when a side failed or was profiled, and
names a scenario field (server, map, size, viewport, renderer, CPU throttle) that differs.

Stroke rows: „Podłoże” and „Podnieś” at radius 5 (11 cells) and radius 12 (25 cells), „Podłoże” at
radius 12 again with „Rodzaje podłoża” on, „Woda” at radius
5, „Barwa” at both radii, „Droga” at 3 nodes, an „Obszar pogody” area, and a „Podnieś” radius 5 drag
corner to corner for the largest stroke box. Each row drags 30 stamps in 2 s. Each row undoes its stroke,
except the wide „Podłoże” row. A weather area counts only its end, so its stamp columns stay empty. A
row whose drag left no undo step is invalid.

`report.md` gives per window the RAF quantiles, page-thread task ms per frame (Chromium's
`TaskDuration`), script ms per frame (`ScriptDuration`) and the map's open time. Where Chromium
composites in software, the page thread reads the canvas back every frame and waits there for the GPU
process to finish drawing it: task ms per frame then follows the frame interval, and script ms per
frame is the page's own work. The load gate, the hidden-tab check and browser errors
invalidate a window as in `bench:browser`.

Each window and each `moves` drag row also gives the page thread's JS allocation, per frame or per
event, and its collections: the count and pause ms per second in a window, the pause ms over a drag.
They come from V8's `MinorGC` and `MajorGC` trace events (category `v8`, which records little else) on
the page's `CrRendererMain` thread: allocation is the heap's used size growth between collections, from
`Runtime.getHeapUsage` at the span's start to its end, so array buffers' backing stores and the
workers' heaps are not in it, and a pause is a collection's atomic pause, not the concurrent marking
beside it. The summary keys are `allocKbPerFrame` and `gcPerSecond` of a window, `allocKbPerMove` and
`gc` of a drag. Allocation repeats within a few percent from run to run; a drag's few collections make
its pause ms noisy, a window's per second less so. A plain `Runtime.getHeapUsage` or
`Performance.getMetrics` delta is no allocation count: any collection inside the span shrinks it.

## Render comparisons

Capture both versions with the same paused checkpoint:

```bash
npm run bench:browser-shots -- capture <checkpoint> <origin> <out-dir>
npm run bench:browser-shots -- compare <dir-a> <dir-b>
```

Compares pixels at zoom 1, 0.5, 0.35 and 2. `ON_BENCH_SHOT_STEPS` optionally advances ticks first.
