# Stand builders on the data's construction work cells

**Area:** sim · **Priority:** P2

Builder work slots use the walkable perimeter of the current building footprint as a placeholder:
`constructionWorkCells` derives the candidate cells and `claimWorkCell` assigns the nearest free one.
This lets crews approach any side without treating the finished building's door as a construction
position.

**Source basis:** `[GfxHouse]` records carry `LogicConstructionWorkArea <sizeIdx> <dx> <dy> <run>`. The
pipeline already reads it per house record and level (`extractHouseRecordLevels` in
`packages/formats/src/ini/buildings-gfx/structure.ts`) into each look's `footprint.workArea`; only a ship
yard's site reads it today. Sanity-check the assumed `+x` half-cell run against neighboring decoded
placements and the running original before trusting it for land sites.

## Scope

In `constructionWorkCells`: when the site's look (`houseFootprintOf`) carries a work area, use those
cells (anchored, intersected with walkable); keep the footprint perimeter as fallback for looks without
one and synthetic test content.

## Verify

- `packages/sim/test/systems/settlers/planner/spacing.test.ts` builder-slot cases; **golden moves - builder stand cells change;
  name the mechanic in the commit**.
- A construction-site scene: stand cells hug the site's footprint - **user's eyes**.
