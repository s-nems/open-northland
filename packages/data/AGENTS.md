# Data package contract

`packages/data` owns the schemas of generated content and pure helpers over it.

- Any change to a schema `ir.json` holds, a new lane included, bumps `IR_VERSION`: content of another
  version is regenerated, never read with a gap filled in. `parseGeneratedContentSet` is that gate.
- A lane's default exists for synthetic and test sets that omit the lane. It must not stand in for a lane
  an older pipeline did not write.
- The map format builds on the bounds and base types in `src/map-folder/`, `src/schema/maps/ids.ts` and
  `src/schema/maps/values.ts`. Changing one changes the format of players' maps, which has its own version
  ([Changing the format](../../docs/formats/MAP-FORMAT.md#changing-the-format)).
- Numeric ids keep the scope of their source: when the source scopes an id by tribe or record family, the
  lookup key includes it.
- Validation happens once, at load. A consumer that finds a row malformed needs a stricter schema or
  cross-reference check here, not its own parsing.
