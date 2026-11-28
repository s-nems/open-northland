# Lane encoding: measured

The terrain document's lane encoding becomes a public contract with the first editor release. This
note measures the candidate encodings at 650 x 650 and 1000 x 1000 cells and recommends one, then what
writing and loading the chosen form costs in the app's map stores. The benchmark scripts were
throwaway and live outside the repository.

## Method

- **Synthetic maps.** Source: `wielka_kolonizacja_iii_1_0`, 450 x 550 cells, the largest converted
  map. Target cell (x, y) reads source cell (r(x, 450), r(y, 550)), where r reflects with period 2S
  (r = x mod 2S, or 2S - 1 - that when it reaches S). Seams join equal values, so run lengths and
  value histograms stay those of a real map. Half-cell lanes (`continents`, `roughness`) are mirrored
  the same way at node resolution. Placements: every target node takes the placement of its mirrored
  source node, with its level and owner, in row-major order. That gives 611,260 placements at 650
  (1.45 per cell) and 1,655,636 at 1000 (1.66 per cell); the source has 1.60. Fish are copied into
  each tile; entities are kept as in the source. Both maps pass the real `TerrainMapFile`. Realism
  check: gzip -6 costs 9.6 bytes per cell on the 1000 map and 9.7 on the source.
- **Lane set.** Today's schema, including `typeIds`, `shore` and `continents`, so the real Zod schema
  applies. The planned set from [MAP-FORMAT.md](../../../formats/MAP-FORMAT.md) is sized separately below.
- **In-memory form.** Every lane as a typed array: `typeIds`, `ground.a/b` and placements `Uint16Array`,
  the rest `Uint8Array`, owners `Uint8Array` with 255 for neutral. Today the loader keeps the parsed
  number arrays and `TerrainGraph` copies `roughness` and `tints` into `Uint8Array`; the editor needs
  typed arrays to paint into.
- **Save** is typed doc to stored text: encode the lanes, `JSON.stringify`, plus gzip for E. **Load**
  is stored text to a checked typed doc: gunzip, `JSON.parse`, check, convert.
- **Checks.** A runs the real `TerrainMapFile`, then converts its output to typed arrays. B, C and D
  check the non-lane parts (dictionaries, fish, entities) with Zod, which takes 2 ms, then run one loop
  per lane for length, width and the schema's per-value rule (ground index below its dictionary,
  transition record or 255, roughness at most 15, owner slot, placement range). In C the byte width
  bounds `typeIds`, `elevation`, `brightness`, `shore` and `continents`, so they need no value pass.
- **Machine.** Apple M2 Pro, 32 GB, macOS. Node 26.5.0, 7 repetitions. Chromium 153.0.8010.12 headless
  shell through Playwright 1.65.0, `--mute-audio`, 5 repetitions, a fresh browser per option. Cells
  give the median and (min-max). Node gzip is zlib level 6; Chromium uses `CompressionStream('gzip')`,
  whose level the browser fixes. Peak memory is Node only: the rise of the process's maximum RSS over
  the baseline, one fresh process per option. Treat it as rough.

## Results

"Validate" is the check step alone; A's load also spends 137 ms (650) and 350 ms (1000) converting
Zod's output to typed arrays. For the E rows and "C, gzip at rest", the stored bytes are the gzip.

650 x 650:

| Option | Stored MB | gzip -6 MB | Chromium save ms | Chromium load ms | validate ms | Node save ms | Node load ms | Node load peak MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A numbers, Zod | 35.3 | 4.0 | 175 (172-194) | 664 (646-680) | 477 | 215 | 752 (735-788) | 339 |
| B numbers, loop | 35.3 | 4.0 | 176 (173-187) | 90 (87-92) | 40 | 208 | 125 (119-146) | 115 |
| C base64 | 18.5 | 3.8 | 8 (7-11) | 20 (20-27) | 17 | 5 | 23 (21-24) | 46 |
| C, sparse as numbers | 23.7 | 4.0 | 53 (51-55) | 41 (39-51) | 22 | 57 | 50 (47-58) | 70 |
| D run-length | 32.0 | 4.6 | 165 (148-273) | 349 (331-401) | 121 | 160 | 453 (422-571) | 432 |
| D, sparse as numbers | 28.5 | 4.3 | 121 (115-158) | 205 (196-239) | 74 | 150 | 286 (246-296) | - |
| E gzip of A | 4.0 | - | 868 (854-876) | 715 (688-722) | 480 | 868 | 1047 (1038-1099) | 450 |
| E gzip of B | 4.0 | - | 857 (848-870) | 137 (133-176) | 39 | 860 | 155 (153-162) | - |
| C, gzip at rest | 3.8 | - | 336 (335-338) | 55 (53-60) | 19 | 316 | 48 (45-52) | 99 |

1000 x 1000:

| Option | Stored MB | gzip -6 MB | Chromium save ms | Chromium load ms | validate ms | Node save ms | Node load ms | Node load peak MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A numbers, Zod | 88.4 | 9.6 | 442 (438-461) | 1657 (1573-1685) | 1176 | 584 | 1796 (1716-1912) | 636 |
| B numbers, loop | 88.4 | 9.6 | 446 (435-472) | 220 (215-229) | 92 | 564 | 288 (286-306) | 247 |
| C base64 | 45.9 | 8.9 | 17 (14-23) | 48 (42-56) | 40 | 17 | 54 (54-56) | 98 |
| C, sparse as numbers | 61.1 | 9.6 | 145 (140-155) | 106 (98-109) | 54 | 172 | 126 (124-127) | 139 |
| D run-length | 81.5 | 11.2 | 377 (342-576) | 970 (956-1105) | 299 | 465 | 1249 (1218-1589) | 843 |
| D, sparse as numbers | 72.1 | 10.3 | 309 (291-319) | 516 (497-607) | 169 | 463 | 637 (633-743) | - |
| E gzip of A | 9.6 | - | 2046 (2021-2082) | 1762 (1671-1846) | 1184 | 2137 | 2581 (2569-2739) | 923 |
| E gzip of B | 9.6 | - | 2053 (2036-2061) | 349 (331-371) | 106 | 2114 | 368 (361-375) | - |
| C, gzip at rest | 8.9 | - | 807 (796-814) | 132 (127-139) | 42 | 773 | 110 (109-125) | 232 |

F, 800 x 800 with no format change: 55.2 MB, gzip 6.2 MB, Chromium load 1050 ms with Zod and 135 ms
with B's loop. The same map as base64 is 28.8 MB and loads in 33 ms.

**Autosave** was first timed here on today's lane set; "Library writes at size" below replaces those
numbers with the planned lane set, the app's real stores and the desktop shell.

**Placements** (the `objects` section alone, 1000 x 1000): numbers as today 32.9 MB, gzip 5.1 MB;
numbers without the all-neutral `owners` 24.6 MB, gzip 5.1 MB; base64 u16 triples with u8 levels and
owners 17.7 MB, gzip 4.5 MB; numbers as `[gap, type]` pairs, gap counted from the previous placed
node, 13.2 MB, gzip 1.7 MB; dense half-cell lanes (type u16, level u8) as base64 16.0 MB, gzip 2.4 MB.
Run-length does nothing here: the source's 1,185,579 placement values form 1,184,575 runs.

**Planned lane set** at 1000 x 1000 (`typeIds`, `shore`, `continents` and `owners` dropped, a u8
`materials` lane added, placements as node, type and level columns): numbers with gap-coded nodes
53.5 MB, gzip 5.7 MB; base64 with absolute u32 node indexes 35.7 MB, gzip 9.0 MB; base64 with
gap-coded u32 nodes 35.7 MB, gzip 6.1 MB.

## What the numbers say about the framing

- Compressed size decides nothing. Every option gzips to 8.9 to 11.2 MB at 1000 x 1000, a third of
  the 32 MiB room limit, and base64 gzips within 7% of numbers. The limit that binds is the 64 MiB
  uncompressed cap on the documents and on the room envelope's JSON: numbers exceed it at 1000 x 1000
  (88.4 MB) and base64 does not (45.9 MB).
- A's cost is Zod walking every element: 1176 of its 1657 ms in Chromium. B removes that without
  touching the file and loads in 220 ms.
- Ground, elevation and brightness barely repeat (ground `a` has 241,615 runs in 247,500 cells on the
  source), so D is larger than A after gzip and its nested pairs parse slower than flat numbers.
- gzip at rest (E) repeats what HTTP and the room transfer already do and adds 1.6 s to a 1000 x 1000
  save. F leaves A at 1.05 s per load on an 800 x 800 map.
- The autosave hitch is solvable under every option: a worker that encodes and writes leaves the main
  thread only the copy of the typed doc (7 ms at 1000 x 1000, "Library writes at size"). The format
  rules out storing the typed doc itself ("Autosave writes the same documents"), so the encodings
  differ on load, export, transfer and memory.

## Non-performance costs

| | B numbers | C base64 | D run-length |
| --- | --- | --- | --- |
| Read or diff the file | The writer emits the whole document as one line; a lane holds up to 4 M values, so a diff needs a decoder or a row-per-line writer | Same, and the lane text means nothing to a reader; dictionaries and small lists read the same in both | Readable only for lanes with long runs |
| Hand edit | Possible: find index y * W + x on a long line | Not by hand; needs a script | A one-cell change splits a run |
| Third-party tool | `json.load`, values directly | Base64 decode plus a little-endian view, one line with NumPy (`frombuffer(b64decode(s), '<u2')`) | Expand pairs first |
| Migration step | Rewrites arrays directly | Same once the reader decodes every lane before the step chain runs and encodes after | Expand, rewrite, re-encode |
| Endianness and width | None | Must state little-endian; a C reader copies into `uint16_t` instead of casting; a big-endian host swaps | None |
| A lane needs a wider type later | No change | The lane's `encoding` tag changes; a reader that accepts u8, u16 or u32 on every lane and range-checks values reads it without a version bump | No change |
| Error points at a cell | Yes, from the loop: `ground.a[300500] (x 500, y 300): value 672`; today's Zod invariant says only `ground: ... indexes outside its patterns list` | Same for values; a truncated string reports only a byte count | Index known after expansion |
| Code written for the benchmark | 134 lines | 132 lines | 147 lines |

The line counts share 120 lines: the lane table, per-value rules, the error that names the cell, the
generic encode and decode, and the Zod schema for the non-lane parts. Each lane kind adds 14 (numbers),
12 (base64) and 27 (run-length) lines. A adds no code beyond the higher limit.

## Verdict

Choose C: every grid lane and every placement column as base64 of little-endian packed bytes with a
declared width, `{ "encoding": "u8" | "u16" | "u32", "data": "..." }`; dictionaries, fish and other
short lists stay plain JSON. It halves the stored bytes, so a 1000 x 1000 map fits the existing 64 MiB
caps with today's lane set (45.9 MB) and the planned one (35.7 MB) without raising them. It loads in
48 ms in Chromium against 220 ms for B and 1657 ms for A, saves in 17 ms, and its load peaks at 98 MB
in Node against 247 MB for B. Its costs are the spec's byte order and width rules and a two-line decode for outside
tools; the `encoding` tag absorbs a later widening. Run migration steps over decoded lanes so they read
the same as under numbers. Store placement nodes as gaps from the previous node if download size ever
matters: 6.1 MB instead of 9.0 MB gzip at 1000 x 1000.

B is the fallback if the owner weighs plain-JSON tooling above 2x bytes. It then needs the 64 MiB caps
raised and the autosave moved to a worker or to structured clone. Reject A (Zod per element), D (no
runs in the lanes that dominate), E (gzip twice, 2 s saves) and F (a smaller limit that fixes nothing).

## Library writes at size

Spike M0-S6: what an autosave and a load of a whole v1 pack cost through the app's two map stores.
The probe scripts were throwaway and are not in the repository.

### Method

- **Pack.** The synthetic maps of "Method" above, encoded in the planned lane set by MAP-FORMAT.md's
  rules (narrowest width per lane, gap-coded node and cell sets, `tints` left out): `materials`,
  `ground`, `transitions`, `elevation`, `shade`, `roughness`, `roads`, `objects`, `fish`. Exception
  lists take the worst map's share in [derived-lanes.md](derived-lanes.md) (0.15% of cells for
  `shade`, 0.34% of nodes for `roughness`), roads 0.5% of nodes. The other four documents are the
  largest of each kind in the converted corpus: Walhalla's script (0.47 MB), the largest briefing
  (1.02 MB), strings and meta. Assets, where named, are 16 random 1 MiB files, 16 MiB in all (the map cap is 24 MiB, MAP-FORMAT.md "Assets").
- **Web.** `browserInstalledMapStorage()` from `packages/app/src/content/map-source/storage.ts`
  bundled unchanged, in the page or in a module worker. Chromium 158.0.8127.18 through Playwright
  1.65.0, `channel: 'chromium'`, headless, `--mute-audio`, a persistent temporary profile.
- **Desktop.** `createDesktopMapStore` from `packages/desktop/src/maps/store.ts` bundled unchanged:
  in Node 26.5.0 for the shell side, and in Electron 45.3.0 (Chromium 156) behind a hidden sandboxed
  window whose preload exposes the same `maps.commit` as the shell's, rooted in a temporary directory.
- **Main thread.** The longest gap between ticks of a `MessageChannel` loop running through the
  operation, which is the longest task; the synchronous time inside `IDBObjectStore.put` (the value
  is cloned there) and inside `ipcRenderer.invoke` (the arguments are serialized there) is timed
  separately. Wall time runs until the transaction completes or the commit resolves.
- **Machine.** Apple M2 Pro, 32 GB, macOS, shared with other agents: every row names the load average
  (1, 5, 15 minutes) before its block. Medians of 7 repetitions after one warm-up, with (min-max).

### Pack sizes

| Map | Terrain MB | Pack MB | Pack with 16 MiB assets MB |
| --- | --- | --- | --- |
| 650 x 650, 611,260 objects | 9.81 | 11.33 | 28.11 |
| 1000 x 1000, 1,655,636 objects | 24.55 | 26.07 | 42.85 |

The terrain is 24.55 MB, not the 35.7 MB estimated above for the planned set. The estimate stored
node columns at u32; by the narrowest-width rule the objects' gaps fit u16 here (largest gap under
65,536), which saves 4.4 MB. The exception lists are sized from the rules, not from U1's default,
under which every cell off brightness 127 (971,666 cells) is a `shade` exception and adds 2.6 MB. The
remaining 4.2 MB is not traced. A map whose gaps need u32 is about 18% larger, and every write time
below grows about linearly with the bytes.

### Writing a whole pack

Load is 14.7 to 17.7 for the Chromium rows and 20.2 18.7 26.1 for the Node rows. Electron ran three
times, at 18.7, about 40, and 18 to 26; its rows give the three medians.

| Scenario, 1000 x 1000 (650 x 650) | Tool | Longest main-thread task ms | Wall ms |
| --- | --- | --- | --- |
| Encode and commit on the main thread | Chromium | 69.7 (66.2-71.5) (27.9); of it `put` 37.3 (16.3) | 120.0 (115.7-128.0) (52.2) |
| The same with 16 MiB of assets | Chromium | 72.2 (66.3-75.6) (30.0) | 146.1 (136.3-158.8) (80.5) |
| Encode lane by lane, yielding between lanes, then commit | Chromium | 41.5 (38.1-46.3) (24.6) | 141.8 (129.2-168.2) (73.9) |
| Worker encodes and commits; the page posts a copy of the typed doc | Chromium | 7.1 (6.9-7.8) (4.3) | 158.1 (143.0-182.7) (62.0) |
| The same with 16 MiB of assets posted | Chromium | 11.9 (11.0-14.8) (8.2) | 178.5 (163.4-237.4) (87.6) |
| Worker encodes and writes the terrain document alone | Chromium | 4.4 (3.8-4.8) (1.9) | 117.8 (114.7-124.5) (52.6) |
| Script document alone, on the main thread | Chromium | 1.5 (1.4-1.6) | 2.4 (2.3-2.4) |
| Post only the changed lanes to a worker: `elevation` (1 MB) / `objects` (11.6 MB) | Chromium | 0.1 (0.1-0.2) / 1.9 (1.7-6.3) | - |
| Encoding alone on the main thread | Electron | 67.6 / 75.2 / 87.3 | - |
| `window.desktop.maps.commit` from the main thread | Electron | 12.0 (10.7-18.4) / 16.4 (13.2-21.3) / 22.1 (11.2-73.4); 650: 5.0 / 9.6 / 5.4 | 51 / 75 / 69 |
| The same with 16 MiB of assets | Electron | 17.1 / 20.1 / 23.7 | 82 / 91 / 157 |
| Worker encodes and posts the commit over a `MessagePort` to the main process | Electron | 7.2 / 8.6 / 8.4; 650: 4.5 / 5.0 / 4.9 | 129 / 169 / 156 |
| One document over IPC: terrain / script | Electron | 8.4 / 9.8 / 15.9 and 0.2 | - |
| The shell's `commit` of the whole pack | Node | event loop 2.4 (1.0-13.2) | 25.7 (17.0-53.7) (13.6) |
| The same with 16 MiB of assets | Node | 3.4 (2.3-96.9) | 63.5 (46.8-189.4) (48.4) |
| Writing one document beside the live one, then a rename: terrain / script | Node | 0.9 / 0.3 | 19.5 (12.5-34.4) / 1.5 (1.2-2.5) |
| A new generation folder with one document written and the rest hard-linked, then the manifest rename: script / terrain (load 60) | Node | - | 19.1 (14.7-28.9) / 30.0 (23.3-54.0) |
| `fsync` of the 24.55 MB terrain file (load 14.6) | Node | - | write 9.5, write and `fsync` 13.0 |

- Encoding on the main thread misses 16 ms at both sizes. Encoding lane by lane does not help: the
  largest lane or the UTF-8 step is 38 ms, and one `put` of the 24.55 MB terrain is a single 37 ms task
  that cannot be split.
- A worker that encodes and writes keeps the main thread under 16 ms on both platforms. On desktop
  that needs a port from the worker to the shell; a `maps.commit` from the page costs 11 to 22 ms at
  1000 x 1000, at or over the budget on this machine.
- The encoder here took 35 ms for the planned terrain at 1000 x 1000 against 17 ms above for today's
  lanes: its width scans and gap coding may account for that; M1-01's codec decides the real number.

### Bytes per autosave

- Web: the page hands IndexedDB 26.07 MB (42.85 MB with assets). Chromium stores the terrain value
  compressed: after one save the database holds 9.1 MB, the terrain file 8.76 MB and the script
  0.47 MB uncompressed; after ten more saves of the same map it holds 11.1 MB, so nothing piles up and
  each save writes about 9.2 MB to disk. Random asset bytes do not compress: 28.6 MB with them.
- Desktop: every commit writes the whole pack uncompressed into a new generation folder, 26.07 MB
  (42.85 MB with assets), then deletes the previous one. At rest one generation exists, during a commit
  two. Nothing is flushed with `fsync`.
- A per-document write of the script is 0.47 MB on both.

### Load at 1000 x 1000

Chromium, load 16.9 18.0 26.1, the map stored by the web store; computed-lane rows are stand-ins doing
the walk MAP-FORMAT.md's rules describe, not the rules of M1-04b.

| Step | ms 1000 x 1000 | ms 650 x 650 |
| --- | --- | --- |
| Read from IndexedDB | 17.4 (16.6-23.0) | 8.2 |
| UTF-8 decode, `JSON.parse`, base64 decode, value checks | 4.9, 2.2, 9.3, 14.2 | 1.8, 0.8, 3.2, 5.5 |
| `groundLattice` (`packages/data/src/ground-lattice.ts`, unchanged) | 397.8 (388.0-428.3) | 177.1 |
| Continents flood fill | 111.7 (77.2-150.0) | 51.5 |
| Roughness | 33.5 (31.2-41.9) | 18.4 |
| Brightness | 8.8 (4.9-11.2) | 4.7 |
| Total, one main-thread task | 593 (570-686) | 281 (256-304) |

The encoded lanes load in about 48 ms; the computed lanes cost the rest, and `groundLattice` most of
it. The game already builds that lattice for collision (`packages/app/src/content/map/collision.ts`),
so continents can share it.

### At quota

- Web, browser quota: a temporary profile gets 10 GiB per origin here (95 GB free). The DevTools
  protocol's `Storage.overrideQuotaForOrigin` is accepted and changes nothing in this build, so the
  profile was put on a 400 MB volume. It took 26 packs of 1000 x 1000 (`usage` 242.5 MB, counted
  compressed); the 27th failed with `QuotaExceededError` (empty message) while about 150 MB were still
  free on the volume. The failed map left no file and no record, the 26 others stayed whole;
  overwriting a stored map failed the same way and kept the old copy; a 0.47 MB script write passed.
- Web, the app's budget: `MAX_INSTALLED_MAP_BYTES` is 512 MiB counted from the uncompressed
  `record.size`, and a user's maps are never evicted, so about 20 maps of 1000 x 1000 (11 with 16 MiB
  of assets, 45 of 650 x 650) fill it; the next install throws `MapStorageFullError` before any write.
- Desktop: no budget. On a 150 MB volume 5 packs fitted and the 6th failed with `ENOSPC`; the staged
  generation was removed, the manifest kept its 5 maps, and overwriting a stored map failed too, since
  the new generation is written before the old one goes, so a full pack of free space is needed. The
  page receives a plain `Error` whose message reads "Error invoking remote method 'maps:commit':
  Error: ENOSPC: no space left on device, write", with no `code`; the menu's import message
  (`localImportMessage`) then shows its generic storage failure, not its "full" text.

### Not settled by M0-S6

- One machine, loaded by other agents (Electron's three runs give 12, 16 and 22 ms for the same
  commit); no small laptop, Firefox or Safari.
- Disk bytes on web are directory sizes, not the bytes the process wrote; whether Chromium always
  compresses large values was not checked.
- The free-space reserve at which Chromium refuses a write (about 150 MB on a 400 MB volume) is
  observed, not explained.
- Without `navigator.storage.persist()` a browser may evict the origin's data under storage
  pressure; the app never asks for it. Not measured.
- `fsync` on APFS does not flush the drive's cache (`F_FULLFSYNC` does).
- The `MessagePort` route with several windows or after a page reload was not tested.
- Little-endian hosts only; the codec was the probe's, not M1-01's.

## Not measured

- The target small laptop: all numbers are from an M2 Pro.
- Browser memory, Firefox and Safari.
- How much of a `CompressionStream` runs on the main thread.
- Load from the library to the first frame.
- Packed gaps narrower than u32 or varints, and a numbers writer that puts one row per line for diffs.
- A real 1000 x 1000 map: the synthetic one mirrors a single map, whose owners are all neutral.
