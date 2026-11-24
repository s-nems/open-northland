# Lane encoding: measured

The terrain document's lane encoding becomes a public contract with the first editor release. This
note measures the candidate encodings at 650 x 650 and 1000 x 1000 cells and recommends one. The
benchmark scripts were throwaway and live outside the repository.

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
  applies. The planned set from [FORMAT.md](../FORMAT.md) is sized separately below.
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

**Autosave in Chromium**, 1000 x 1000 (650 x 650 in brackets). A put is timed until its IndexedDB
transaction completes, which is wall time, not main-thread time.

| Path | Serialize on the main thread ms | Put ms |
| --- | --- | --- |
| Numbers text | 438 (172) | 136 (55) |
| Base64 text | 14 (6) | 76 (30) |
| Typed doc stored as is (structured clone, no text) | 0 | 49 (20) |
| Worker: `postMessage` copies the typed doc, the worker serializes and puts | 8 (3) main thread | numbers 590 (232), base64 104 (40) wall |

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
- The autosave does not have to go through the file format. Storing the typed doc by structured clone
  costs 49 ms with no serialization, and a worker leaves the main thread 8 ms for any encoding. So
  the autosave hitch is solvable under every option; the encodings differ on load, export, transfer
  and memory.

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

## Not measured

- The target small laptop: all numbers are from an M2 Pro.
- Browser memory, Firefox, Safari, and the desktop build's Chromium version.
- How much of an IndexedDB put or a `CompressionStream` runs on the main thread.
- Load from the library to the first frame, and timings for the planned lane set (sizes only).
- Packed gaps narrower than u32 or varints, and a numbers writer that puts one row per line for diffs.
- A real 1000 x 1000 map: the synthetic one mirrors a single map, whose owners are all neutral.
