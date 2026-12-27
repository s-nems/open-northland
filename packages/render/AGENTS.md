# Render package contract

`packages/render` draws sim snapshots with PixiJS. It reads snapshots only, never live component stores: the
sim may run in a worker. `src/data/` stays free of Pixi, because audio and headless tests import it as
`@open-northland/render/data`.

## Cost follows the screen

- Keep display objects between frames and reconcile them. Entities off screen are culled but stay pooled;
  destroy those that left the snapshot. A transient node such as a settler's bubble may go on cull, when
  keeping it would scale with the entities.
- A layer that grows with the view joins three things: the viewport cull, a detail tier in
  `data/view-detail.ts` (or a stated reason to stay at every zoom), and the portrait insets' cull
  (`DepthSortedLayer.hideBandsOutside`). Each inset is one more render of the whole world layer.
- No per-tick pass over `snapshot.entities`. A scene build takes its candidates from the position index
  (`positionedWithin`); shots in flight have no position there, so a build walks all of them. Only a build
  without a viewport, for a screenshot or a test, walks every entity.
- Filters, masks, blend modes and custom palettes per sprite break batching, so give a measured reason.

## Depth and looks

- A new "what draws over what" case picks a pass or a same-anchor paint step in `data/scene/depth.ts`, not a
  sort-row override of its own: the order of the passes is the original's.
- Team colour remaps a palette band. It is not a tint of the whole sprite.
- The sprite sheet grows in place: a people or a building look joins it while the world draws. Anything kept
  from what the sheet drew compares `sheetRevision` besides the sheet.
- A building's art is found by its look alone (`readBuildingLook`). A settler's art keys by the job he is
  played as (`playedJobOf`), a head-count by `PersonJobOf`.

## Shader size is a budget

The Direct3D compiler behind ANGLE on Windows inlines every GLSL function before it optimises, so a fragment
shader costs its size after inlining. Shapes that Metal compiled in milliseconds froze the game at the
loading screen on Windows for minutes.

- Read textures in one pass over the sampler chain. A sampling function called from each branch, or a chain
  walked once per tap, compiles once per branch or tap. `gpu/world-batch/shader.ts` gathers its taps first;
  the magnifiers (xBR and the others) stay out of per-slot code.
- Pick the slot with a `switch`: nested if-chains took twice as long to compile. A loop the compiler unrolls
  in every branch costs the same way, so work out its weights once, outside the chain
  (`gpu/map-objects/decor-shadow-shader.ts`).
- Add a new GL program or generated variant to `gpu/shaders/catalog.ts`. The budget test and the Windows
  compile check see only the programs listed there.
