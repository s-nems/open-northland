# Terrain region redraw: measured

What one brush stamp costs to redraw on today's renderer, what a region rebuild costs, and which
parts of the renderer stand in its way. Spike M0-S2 of [PLAN.md](../PLAN.md). The probe was
throwaway and lives outside the repository; its two region paths are described below so M3-02a and
M3-02b can write them again as project code.

## Method

- **Maps.** `wielka_kolonizacja_iii_1_0` (450 x 550, the largest converted map) and synthetic
  650 x 650 and 1000 x 1000 maps mirrored from it as [lane-encoding.md](lane-encoding.md) describes:
  every terrain lane, and every placement at node resolution. Lanes are typed arrays, as the editor
  holds them (`Uint16Array` for `typeIds` and `ground.a/b`, `Uint8Array` for the rest). Objects are
  the app's own `loadMapObjects` sprites over the mirrored placements: 291,131, 464,143 and
  1,212,264 sprites, about 88% of them flat decor.
- **Real code.** Full sets run `TerrainLayer.set` and `MapObjectLayer.set` as the game calls them, with
  the real ground pages and IR. The region prototype calls the same building blocks: `buildChunks`,
  `ChunkBatcher`, `composeShadingLane`'s arithmetic over a box, `padLaneRows`, `buildGroundMask`,
  `MapObjectLayer.remove` and `add`. It copies `buildGround`'s per-block mesher, which is
  module-private, so it can be called for one block.
- **Stamps.** A height stamp raises the covered cells of a disc by up to 12 units with a linear
  falloff. A ground stamp paints one water pattern on both triangles of the covered cells and clears
  their transitions, the change that moves the water field furthest. Each row is 20 stamps at seeded
  positions plus 5 stamps centred on a block corner, the worst box (four blocks at radius 5); headed
  rows are 6 to 12 positions. Stamps accumulate on the map, as an author's do.
- **Boxes.** E is the edited cells. A height edit changes the shading lane in E plus one cell (the
  hillshade's central difference) and the lift of the vertices on E's nodes; a cell's triangles reach
  one row down and one column across, so the triangles to redraw lie in E plus one. A ground edit
  changes the water fractions in E, the water field's 3 x 3 minimum and mean in E plus one, and so
  the vertices of E plus two. The blocks rebuilt are the 32 x 32 blocks those boxes meet.
- **Paths.**
  - *Current*: rebuild the blocks through the copied mesher and `ChunkBatcher`, swap them in at their
    child index; for a height stamp, `MapObjectLayer.remove` and `add` for every object in E plus one,
    each new record with its new lift and shade.
  - *Height in place*: rewrite the lifted `y` of every vertex on an edited node in the meshes that
    hold it, through the per-mesh node ids `registerTerrainNodes` already keeps, with a partial
    upload (`updateByteRange`); shift each decor quad in E plus one by its lift change (positions,
    `aAnchor`, `aBrightness`) and replace the object's references in the chunk; tall objects are
    removed and added. No block or decor chunk is rebuilt.
  - *Typed-array mesher*: the same block geometry written in two passes (sort each triangle into its
    page batch, then write it at its batch's offset) straight into the final `Float32Array`s, with
    `ChunkBatcher.children`'s paint order and page runs, and no `number[]`, merge copy or spread.
- **Correctness.** After the stamps every block of the prototype was compared attribute by attribute
  (`aPosition`, `aUV`, `aBrightnessUV`, `aWave`, `aWater`, `aPage`) with a full `buildTextured` of the
  edited lanes, and the shading lane and water field with the whole-map functions. All 270, 441 and
  1024 blocks matched, for the current path, the in-place height path and the typed-array mesher.
  The in-place decor shift was not compared with a rebuilt chunk.
- **Machine.** Apple M2 Pro, 10 cores, 32 GB, macOS. Chromium 158 through Playwright 1.65 with
  `channel: 'chromium'`, ANGLE over Metal, muted, cross-origin isolated (fine `performance.now()`),
  `--expose-gc` with a collection before each full set. CPU rows run headless (the real GPU, no
  window); GPU rows run headed in a 1440 x 900 window at zoom 1. The machine was shared with other
  agents' test suites: the 1-minute load average was 7 to 15 on 10 cores for every stamp row and up
  to 36 for one full set. Each row gives its load. Rows were taken in two runs; tables give both
  medians and the min-max over both.
- **GPU rows.** The view centres on the stamp and settles for four frames. Then the stamp runs, and
  the next frame uploads what it rebuilt. "Main thread" is the stamp plus that frame's render call;
  "render CPU" and "GPU drain" are that frame's render call and its wait on a 1 x 1 `readPixels`, each
  less the median of the still frame before it. Upload bytes count `bufferData` and `bufferSubData`
  in that frame.

## Results

### Full set

| Scenario | Tool | Load | Median, run 1 / run 2 | Min-max |
| --- | --- | --- | --- | --- |
| `TerrainLayer.set`, 450 x 550 | CPU, headless | 36 / 22.5 | 538 / 588 ms | 498-643 |
| The same, lanes as `number[]` (the game's loader today) | CPU | 25 / 11.5 | 739 / 566 ms | 550-770 |
| `TerrainLayer.set`, 650 x 650 | CPU | 14.8 / 10.8 | 1026 / 991 ms | 961-1115 |
| `TerrainLayer.set`, 1000 x 1000 | CPU | 14.3 / 11.2 | 2471 / 2337 ms | 2292-2583 |

Where a 650 x 650 set spends its time (run 2, medians): meshing every block 935 ms, the water field
19.3, the weather mask (built on first weather) 16.3, the shading lane 13.9, the vertex-colour bind
10.9, `dominantGroundColour` 10.1, the elevation field 2.9, padding the lane 1.0. At 1000 x 1000:
meshing 2226, water 45, mask 36, shading 32, `dominantGroundColour` 27, bind 24.

Destroying a map's blocks grows faster than the map: 48 ms at 450 x 550 (956 meshes), 153 to 196 at
650 x 650 (1666), 721 to 868 at 1000 x 1000 (3825). Every mesh carries its own `Shader` and `Texture`,
which subscribe to sources every mesh shares (the shading lane, the wave and cover uniforms, the cover
texture, the ground pages); removing one listener rebuilds that source's list of all of them.

| Whole map through the mesher | Load | Current | Typed-array |
| --- | --- | --- | --- |
| 450 x 550, 270 blocks | 10.8 | 471 ms (459-472) | 197 ms (194-230) |
| 650 x 650, 441 blocks | 10.3 | 950 ms (911-1026) | 372 ms (359-374) |
| 1000 x 1000, 1024 blocks | 7.5 | 2023 ms (2010-2182) | 872 ms (831-915) |

Headed, after a full set, with every block shown: the render call that uploads the whole map takes
67 to 70 ms at 450 x 550 (139 MB), 190 to 210 ms at 650 x 650 (241 MB) and 399 to 414 ms at
1000 x 1000 (568 MB), and the GPU drains in 8 to 9, 15 to 21 and 18 to 26 ms more (load 8 to 10). A
1440 x 900 view at zoom 1 uploads 1.2 to 2.5 MB of it.

`MapObjectLayer.set` with all sprites: 0.45 to 0.63 s at 450 x 550, 0.70 to 0.72 s at 650 x 650, 1.88
to 2.0 s at 1000 x 1000.

### One stamp, CPU

Milliseconds of the stamp and its redraw, the texture updates included, headless.

| Map | r | Path | Median, run 1 / run 2 | Min-max | Block corner, run 1 / run 2 | Load |
| --- | --- | --- | --- | --- | --- | --- |
| 450 x 550 | 1 | height, current | 8.16 / 6.24 | 2.30-31.56 | 16.74 / 15.30 | 14.8 / 10.8 |
| 450 x 550 | 1 | height, in place | 0.37 / 0.28 | 0.19-1.34 | 0.32 / 0.36 | 14.8 / 10.8 |
| 450 x 550 | 1 | ground, current | 4.41 / 4.22 | 1.93-6.72 | 9.51 / 8.69 | 14.8 / 10.8 |
| 450 x 550 | 1 | ground, typed-array mesher | 2.03 | 1.03-7.50 | 4.59 | 10.8 |
| 450 x 550 | 5 | height, current | 8.88 / 8.20 | 2.03-20.93 | 17.10 / 15.92 | 14.8 / 10.8 |
| 450 x 550 | 5 | height, in place | 0.66 / 0.52 | 0.20-1.20 | 0.63 / 0.66 | 14.8 / 10.8 |
| 450 x 550 | 5 | ground, current | 4.91 / 4.25 | 1.97-8.88 | 9.39 / 9.02 | 14.8 / 10.8 |
| 450 x 550 | 5 | ground, typed-array mesher | 1.99 | 0.94-4.31 | 4.53 | 10.8 |
| 450 x 550 | 16 | height, current | 25.52 / 24.97 | 13.08-56.63 | 23.93 / 22.63 | 14.8 / 10.8 |
| 450 x 550 | 16 | height, in place | 2.78 / 2.29 | 1.59-3.89 | 2.56 / 2.38 | 14.8 / 10.8 |
| 450 x 550 | 16 | ground, current | 9.23 / 8.43 | 7.86-14.38 | 8.72 / 8.38 | 14.8 / 10.8 |
| 450 x 550 | 16 | ground, typed-array mesher | 3.90 | 3.40-6.53 | 3.79 | 10.8 |
| 650 x 650 | 1 | height, current | 7.57 / 7.69 | 2.90-30.58 | 17.72 / 16.98 | 14.3 / 11.8 |
| 650 x 650 | 1 | height, in place | 0.33 / 0.58 | 0.24-2.23 | 0.50 / 0.51 | 14.3 / 11.8 |
| 650 x 650 | 1 | ground, current | 3.14 / 3.01 | 2.05-9.00 | 11.41 / 10.31 | 14.3 / 11.8 |
| 650 x 650 | 1 | ground, typed-array mesher | 1.75 | 1.24-4.75 | 5.64 | 11.8 |
| **650 x 650** | **5** | **height, current** | **11.50 / 11.31** | 4.86-17.81 | 19.17 / 18.09 | 14.3 / 11.8 |
| **650 x 650** | **5** | **height, in place** | **0.73 / 0.88** | 0.31-1.88 | 0.83 / 0.86 | 14.3 / 11.8 |
| **650 x 650** | **5** | **ground, current** | **5.82 / 5.88** | 2.19-13.88 | 10.79 / 21.08 | 14.3 / 11.8 |
| **650 x 650** | **5** | **ground, typed-array mesher** | **2.18** | 1.27-5.40 | 6.48 | 11.8 |
| 650 x 650 | 16 | height, current | 25.69 / 27.69 | 9.88-38.63 | 26.21 / 27.94 | 14.3 / 11.8 |
| 650 x 650 | 16 | height, in place | 2.92 / 3.69 | 1.00-17.34 | 2.84 / 2.89 | 14.3 / 11.8 |
| 650 x 650 | 16 | ground, current | 10.75 / 10.75 | 7.06-39.00 | 9.91 / 10.07 | 14.3 / 11.8 |
| 650 x 650 | 16 | ground, typed-array mesher | 5.51 | 4.18-13.93 | 4.52 | 11.2 |
| 1000 x 1000 | 1 | height, current | 15.03 / 10.65 | 6.14-25.13 | 22.85 / 19.60 | 9.7 / 7.0 |
| 1000 x 1000 | 1 | height, in place | 0.93 / 0.76 | 0.59-5.67 | 1.15 / 0.75 | 9.7 / 7.0 |
| 1000 x 1000 | 1 | ground, current | 4.92 / 4.39 | 2.61-8.44 | 14.61 / 13.78 | 9.7 / 7.0 |
| 1000 x 1000 | 1 | ground, typed-array mesher | 3.43 | 1.47-9.28 | 7.97 | 7.0 |
| 1000 x 1000 | 5 | height, current | 14.14 / 17.49 | 6.41-67.89 | 22.63 / 22.24 | 9.7 / 7.0 |
| 1000 x 1000 | 5 | height, in place | 1.16 / 1.18 | 0.65-3.78 | 1.31 / 1.31 | 9.7 / 7.0 |
| 1000 x 1000 | 5 | ground, current | 5.88 / 6.13 | 2.85-11.06 | 13.06 / 12.75 | 9.7 / 7.0 |
| 1000 x 1000 | 5 | ground, typed-array mesher | 4.09 | 1.58-6.88 | 7.82 | 7.0 |
| 1000 x 1000 | 16 | height, current | 27.44 / 27.72 | 17.87-34.89 | 29.19 / 30.80 | 9.7 / 7.0 |
| 1000 x 1000 | 16 | height, in place | 3.94 / 4.53 | 2.78-6.94 | 3.77 / 3.50 | 9.7 / 7.0 |
| 1000 x 1000 | 16 | ground, current | 11.69 / 11.94 | 9.45-18.82 | 12.79 / 11.95 | 9.7 / 7.0 |
| 1000 x 1000 | 16 | ground, typed-array mesher | 6.92 | 5.47-11.31 | 6.56 | 7.0 |

A third run of radius-5 ground stamps (30 positions, load 8.5 to 11.6) split the block rebuild into
the build and the swap of the old meshes:

| Map | Mesher | Median | Min-max | Corner | Build | Swap |
| --- | --- | --- | --- | --- | --- | --- |
| 450 x 550 | current | 4.88 | 1.99-13.22 | 9.91 | 4.34 | 0.35 |
| 450 x 550 | typed-array | 2.63 | 0.99-9.47 | 3.91 | 2.00 | 0.28 |
| 650 x 650 | current | 5.11 | 2.14-10.53 | 10.13 | 4.32 | 0.62 |
| 650 x 650 | typed-array | 2.61 | 1.12-17.31 | 4.84 | 2.02 | 0.49 |
| 1000 x 1000 | current | 5.81 | 2.78-13.71 | 13.05 | 4.21 | 1.15 |
| 1000 x 1000 | typed-array | 3.55 | 1.54-10.89 | 7.36 | 1.91 | 1.02 |

The build stays flat across map sizes; the swap grows with the map's mesh count, by the listener
removal above.

Objects in a height stamp's box (E plus one), run 1 / run 2 medians:

| Map | r | Objects | Decor chunks rebuilt | Current: remove, new records, `add` | Of it, `add` | In place |
| --- | --- | --- | --- | --- | --- | --- |
| 650 x 650 | 1 | 27 | 1 | 3.78 / 3.90 ms | 3.64 / 3.62 | 0.13 / 0.25 ms |
| 650 x 650 | 5 | 160 to 196 | 2 | 5.05 / 4.78 ms | 4.11 / 4.11 | 0.46 / 0.49 ms |
| 650 x 650 | 16 | 1370 to 1549 | 4 | 11.87 / 13.32 ms | 9.64 / 10.07 | 2.34 / 2.87 ms |
| 1000 x 1000 | 5 | 203 to 220 | 2 | 7.09 / 8.60 ms | 6.34 / 7.56 | 0.51 / 0.50 ms |

`add` rebuilds every decor chunk an object falls in (2176 px squares, about 1800 cells each) from all
of the chunk's objects, so 27 objects cost almost as much as 160.

A stamp that raises the map's highest lift (650 x 650, radius 5, in place, load 11.6, one stamp):
10.5 ms, of which 7.6 ms rewrite the whole weather mask, whose lift byte is relative to the map's
highest lift, and 0.23 ms refit the cull box of all 441 blocks. The next stamps cost 0.4 to 0.5 ms.

### One stamp, headed GPU

| Map | r | Path | Main thread, run 1 / run 2 | Min-max | Render CPU over a still frame | GPU drain over a still frame | Buffer upload | Load |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 450 x 550 | 1 | height, current, whole lane upload | 8.74 / 7.86 | 6.37-28.42 | 0.28 / 0.23 | 0.97 / 0.67 | 1.08 MB | 9.4 / 11.4 |
| 450 x 550 | 1 | height, in place, row upload | 0.72 / 0.40 | 0.29-2.59 | 0.08 / 0.03 | 0.88 / 0.32 | 0.22 MB | 9.4 / 11.4 |
| 450 x 550 | 1 | ground, current, whole lane upload | 4.64 / 3.78 | 2.33-5.88 | 0.25 / 0.15 | 0.84 / 0.68 | 0.57 MB | 9.4 / 11.4 |
| 450 x 550 | 1 | ground, typed-array mesher, row upload | 3.09 / 2.22 | 1.48-5.07 | 0.15 / 0.16 | 0.79 / 0.66 | 0.62 MB | 9.4 / 11.4 |
| 450 x 550 | 5 | height, current, whole lane upload | 9.48 / 8.00 | 4.94-27.06 | 0.36 / 0.29 | 1.01 / 1.17 | 1.25 MB | 9.4 / 11.4 |
| 450 x 550 | 5 | height, in place, row upload | 0.79 / 0.70 | 0.25-3.85 | 0.04 / 0.02 | 0.47 / 0.32 | 0.32 MB | 9.4 / 11.4 |
| 450 x 550 | 5 | ground, current, whole lane upload | 5.76 / 5.58 | 2.07-11.72 | 0.24 / 0.24 | 0.68 / 1.05 | 1.16 MB | 9.4 / 11.4 |
| 450 x 550 | 5 | ground, typed-array mesher, row upload | 3.28 / 2.45 | 1.08-10.37 | 0.24 / 0.23 | 0.92 / 0.82 | 1.15 MB | 9.4 / 11.4 |
| 450 x 550 | 16 | height, current, whole lane upload | 26.18 / 27.84 | 18.07-44.84 | 0.57 / 0.51 | 3.75 / 1.82 | 3.41 MB | 9.4 / 11.4 |
| 450 x 550 | 16 | height, in place, row upload | 2.90 / 2.70 | 1.36-6.15 | 0.11 / 0.08 | 0.15 / 0.58 | 0.45 MB | 9.4 / 11.4 |
| 450 x 550 | 16 | ground, current, whole lane upload | 13.27 / 9.46 | 8.70-19.50 | 0.47 / 0.37 | 1.30 / 0.70 | 2.19 MB | 9.0 / 11.4 |
| 450 x 550 | 16 | ground, typed-array mesher, row upload | 4.74 / 4.30 | 4.06-4.76 | 0.35 / 0.36 | 1.22 / 1.13 | 2.24 MB | 9.0 / 11.4 |
| 650 x 650 | 1 | height, current, whole lane upload | 9.36 / 9.31 | 6.93-19.63 | 0.37 / 0.32 | 1.35 / 0.54 | 1.22 MB | 8.2 / 9.4 |
| 650 x 650 | 1 | height, in place, row upload | 0.60 / 0.50 | 0.29-1.82 | 0.03 / 0.04 | 0.28 / 0.16 | 0.47 MB | 8.2 / 9.4 |
| 650 x 650 | 1 | ground, current, whole lane upload | 5.49 / 5.68 | 2.76-7.80 | 0.23 / 0.26 | 0.75 / 0.90 | 1.14 MB | 8.2 / 9.4 |
| 650 x 650 | 1 | ground, typed-array mesher, row upload | 1.89 / 2.64 | 1.41-6.90 | 0.13 / 0.19 | 0.87 / 1.13 | 0.61 MB | 8.2 / 9.4 |
| **650 x 650** | **5** | **height, current, whole lane upload** | **9.55 / 8.88** | 5.56-15.14 | 0.37 / 0.33 | 1.73 / 1.23 | 1.28 MB | 8.2 / 9.4 |
| **650 x 650** | **5** | **height, in place, row upload** | **0.90 / 0.84** | 0.43-2.00 | 0.04 / 0.04 | 0.25 / 0.37 | 0.37 MB | 8.2 / 9.4 |
| **650 x 650** | **5** | **ground, current, whole lane upload** | **6.82 / 6.28** | 3.11-12.32 | 0.29 / 0.26 | 1.16 / 1.06 | 1.19 MB | 8.2 / 9.4 |
| **650 x 650** | **5** | **ground, typed-array mesher, row upload** | **4.12 / 2.68** | 1.32-7.25 | 0.30 / 0.23 | 1.59 / 0.94 | 1.19 MB | 8.2 / 9.4 |
| 650 x 650 | 16 | height, current, whole lane upload | 31.58 / 29.57 | 20.44-33.56 | 0.82 / 0.66 | 2.31 / 2.15 | 3.66 MB | 8.2 / 9.4 |
| 650 x 650 | 16 | height, in place, row upload | 2.74 / 2.58 | 1.86-4.75 | 0.14 / 0.14 | 0.14 / 0.31 | 0.81 MB | 8.2 / 9.4 |
| 650 x 650 | 16 | ground, current, whole lane upload | 12.82 / 11.68 | 9.34-18.53 | 0.55 / 0.55 | 1.55 / 1.50 | 2.02 MB | 8.2 / 9.4 |
| 650 x 650 | 16 | ground, typed-array mesher, row upload | 7.91 / 6.42 | 5.14-14.11 | 0.42 / 0.35 | 2.96 / 1.35 | 2.27 MB | 8.2 / 9.4 |
| 1000 x 1000 | 1 | height, current, whole lane upload | 17.34 / 13.43 | 10.09-23.97 | 0.49 / 0.48 | 1.19 / 0.74 | 1.48 MB | 9.1 / 7.2 |
| 1000 x 1000 | 1 | height, in place, row upload | 0.88 / 0.60 | 0.35-2.80 | 0.06 / 0.03 | 0.92 / 0.43 | 0.43 MB | 9.1 / 7.2 |
| 1000 x 1000 | 1 | ground, current, whole lane upload | 7.19 / 7.16 | 3.70-9.37 | 0.24 / 0.21 | 1.38 / 0.83 | 1.05 MB | 9.1 / 7.2 |
| 1000 x 1000 | 1 | ground, typed-array mesher, row upload | 5.50 / 5.09 | 2.19-8.17 | 0.30 / 0.25 | 1.12 / 0.87 | 1.19 MB | 9.1 / 7.2 |
| 1000 x 1000 | 5 | height, current, whole lane upload | 17.89 / 17.26 | 8.40-39.58 | 0.59 / 0.44 | 2.13 / 1.08 | 2.08 MB | 9.1 / 7.2 |
| 1000 x 1000 | 5 | height, in place, row upload | 1.04 / 0.91 | 0.66-1.97 | 0.06 / 0.04 | 0.26 / 0.30 | 0.34 MB | 8.9 / 7.2 |
| 1000 x 1000 | 5 | ground, current, whole lane upload | 10.30 / 8.54 | 2.81-16.81 | 0.46 / 0.37 | 1.34 / 1.29 | 1.23 MB | 8.9 / 7.2 |
| 1000 x 1000 | 5 | ground, typed-array mesher, row upload | 4.59 / 3.66 | 2.22-8.18 | 0.26 / 0.20 | 0.93 / 0.73 | 1.15 MB | 8.9 / 7.2 |
| 1000 x 1000 | 16 | height, current, whole lane upload | 33.56 / 31.05 | 20.16-41.29 | 0.95 / 0.81 | 4.06 / 2.02 | 3.47 MB | 8.9 / 7.2 |
| 1000 x 1000 | 16 | height, in place, row upload | 6.34 / 4.72 | 3.59-10.83 | 0.15 / 0.09 | 0.75 / 0.21 | 0.69 MB | 8.9 / 7.2 |
| 1000 x 1000 | 16 | ground, current, whole lane upload | 16.37 / 13.45 | 12.04-17.66 | 0.63 / 0.51 | 2.02 / 0.81 | 2.22 MB | 8.9 / 7.2 |
| 1000 x 1000 | 16 | ground, typed-array mesher, row upload | 12.23 / 8.13 | 6.19-16.67 | 0.65 / 0.46 | 2.25 / 0.88 | 2.27 MB | 8.9 / 7.2 |

Textures alone (headed, 10 repetitions each, load 7 to 11): re-uploading the whole R8 shading lane
through `BufferImageSource.update()` costs the main thread 0.03 ms at 450 x 550 and 650 x 650 (0.25 and
0.42 MB) and 0.17 to 0.20 ms at 1000 x 1000 (1 MB); 13 changed rows through `texSubImage2D` cost 0.005
to 0.015 ms. The RG8 weather mask re-uploads in 0.04, 0.05 to 0.07 and 0.34 to 0.37 ms (0.49, 0.84 and
2 MB). The GPU finishes a whole-lane upload within 0.1 to 0.25 ms.

### Memory

| Map | Triangles | Meshes | Terrain geometry | JS heap with objects |
| --- | --- | --- | --- | --- |
| 450 x 550 | 619,600 | 956 | 141.3 MB | 593 MB |
| 650 x 650 | 1,066,408 | 1666 | 243.1 MB | 844 MB |
| 1000 x 1000 | 2,497,772 | 3825 | 569.5 MB | 1803 MB |

A triangle owns its three vertices, 76 bytes each: `aPosition` 8, `aUV` 8, `aVertexColor` 12,
`aSampleBounds` 16, `aBrightnessUV` 8, `aWave` 4, `aWater` 12, `aPage` 4, the index 4. Pixi keeps the
typed arrays after upload, so the geometry is held twice once every block has been drawn: in the page
and on the GPU. The heap column is the headless run with every sprite loaded.

## What dominates

- **The block mesher.** About 85 to 90% of a block rebuild on the current path: `pushTriangle` pushes
  into `number[]` with spreads and allocates a tuple per vertex (`positions`, `triangleANodes`,
  `nodeLaneUV`, `nodeCell` behind `nodeLift` and the water field), `ChunkBatcher.shadedMesh` copies
  every batch into a merged one, and `meshGeometry` takes each triangle's sample bounds with
  `Math.min(...)`. The typed-array mesher builds the same geometry 2.1 to 2.6 times faster; what it
  leaves is the per-vertex field calls and the Pixi objects.
- **The decor chunk rebuild.** `MapObjectLayer.add` walks every object of each chunk the stamp
  touches (`includeObject`, `binOf`, `buildRun`), not the objects that moved.
- **Tearing meshes down.** The listener removal on shared sources: a quarter of a typed-array block
  rebuild at 650 x 650, growing with the map.
- **Not the uploads.** A radius-5 rebuild uploads about 1.2 MB: 0.3 ms more render CPU, about 1 ms more
  GPU. Texture uploads are under 0.4 ms even whole.

## Seams in the renderer

The spike found sixteen seams. M3-02a and M3-02c opened those of the ground, M3-02b those of the
objects and the minimap cells.

In place (`packages/render/src/gpu/`, `packages/render/src/data/terrain/` and `data/minimap/`):

- `WorldRenderer.updateTerrainRegion(box, 'height' | 'ground')` redraws an edited box beside
  `setTerrain`, after the caller wrote the lanes it holds in place, and `finishTerrainEdit` runs what
  reads the whole map at a stroke's end (the backdrop colour, `GroundTone`). The renderer keeps one
  `EditableElevationField` per map, whose highest lift `raiseMaxLift` grows, and never resets the weather
  cover.
- `terrain/ground-blocks.ts` keeps the blocks by their place: a ground edit re-meshes the blocks its box
  meets two cells out and swaps each in at its child index, shown as before; a height edit rewrites the
  lifted `y` of the vertices on its nodes through the per-mesh node ids and uploads that byte span, and
  re-meshes only a block whose flat triangles bake their shade. Every block's cull box is refitted when
  the highest lift grows. A freed block frees its meshes' geometry and shaders.
- The ground mesher is made once per map (`texturedMesher`, `flatMesher`) and reads the water field, the
  weather cover and the name dictionaries as they are when a block is meshed; a dictionary may only
  grow at its end (`appendedNames`).
- `terrain/block-writer.ts` writes a block in two passes: each triangle's corners into scratch arrays
  kept per map, tagged with their batch (a page in a layer, or a flat tint), then every mesh sized once
  and filled in paint order: flat tints, base pages, the under-transitions, the top transitions, and
  consecutive shaded batches in one mesh of up to eight pages that agree on manual sampling, each
  vertex naming its page. A block starts clean whatever the block before it left.
  `terrain/cell-triangles.ts` takes each node's lift, lane UV and water once per block. In `terrain/materials.ts` each mesh keeps its own shader, but the
  sources every mesh binds (the shading lane, the water clock, the weather cover) sit in one bind group
  per map, and the page views are one per page: freeing a block walks only its pages' listener lists,
  and a resized cover is rebound once.
- `terrain/shading-lane.ts` recomposes the shading lane over a box (`composeShadingBox`), writes its
  padded rows and uploads them through Pixi's ranged `BufferImageSource.update(start, end)`.
- `WaterGrid` keeps the water fractions and their neighbourhood and recomputes a box; a land map takes
  its grid at its first ground edit.
- The weather mask stores the elevation byte at a fixed scale, so a box rewrite (`writeGroundMaskBox`)
  never needs the whole mask again.
- `TerrainVertexColors` binds per block, and a re-meshed block takes the tints already applied;
  `RoadLayer` takes a re-meshed block (`swapChunk`) and re-meshes the roads over lifted nodes (`relift`).
- `WorldRenderer.moveMapObjects` (`MapObjectLayer.move`) takes each object's old record and the same
  object placed again with its new `lift` and `brightness`. A decor object's quads take the new corners,
  `aAnchor` and `aBrightness` where they lie (`moveDecorQuads`, uploaded with `updateByteRange`), and the
  new record takes the old one's place in the chunk's `quads`, in the build's order, in the animated
  and clipped batch slots, the light index and a playing clip. A tall object takes its old place in its
  block and mints anew. Chunk and bin bounds hold the pre-lift feet, and the cull pad grows with the
  height field, so nothing is refitted. A pair that batches otherwise is removed and added.
- `writeCellColoursInBox` rewrites a box of the per-cell ground colours that the minimap and
  `GroundTone` read.

## Not measured

- An idle machine. Every row carries a load of 7 to 15 on 10 cores; maxima run 2 to 5 times the
  medians, and GPU differences near 1 ms sit close to the noise.
- The editor's derived lanes in the box (transitions, brightness, roughness): only the renderer's part
  of a stamp is here.
- A real brush's mix of triangles: the ground stamp paints one water pattern with its transitions
  cleared.
- Roads re-meshed, `GroundTone`, the minimap picture, fog. (M3-02b compared the in-place decor move
  with a load of the moved records.)
- Tints on a rebuilt block: the probe's per-vertex write is a cost stand-in.
- Brush sizes above radius 16; UI.md allows size 25.
- Frame intervals of a stroke in a real frame loop (`bench:editor`).
- A real 1000 x 1000 map: the synthetic one mirrors one map.
