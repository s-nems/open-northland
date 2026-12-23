# Map format package contract

`packages/map-format` owns the versioned documents of a map:
[MAP-FORMAT.md](../../docs/formats/MAP-FORMAT.md). Released formats are frozen, because the maps are players'
own work; [Changing the format](../../docs/formats/MAP-FORMAT.md#changing-the-format) has the procedure.

- A schema change follows `MAP_FORMAT_VERSION`, not `IR_VERSION`. The format imports no IR balance constant.
- Tables it imports from `packages/data` (colour names, weather kinds, text alignment, mission tables, bounds
  and base types) are part of the format, so editing one there is a format change.
- `src/` is integer-only and deterministic, because the sim reads two of the computed lanes.
- Every document schema passes through `boundedLists`. A list longer than its default cap states its length
  in the schema and in MAP-FORMAT.md.
- `validate/` never throws; `lower/` refuses with `ScriptNotLowered`, not a raw error.
- `npm run check:pack-maps` checks the maps the data pack ships in this format, in seconds; `test:changed`
  runs it on a format change. Rewrite a refused map to the changed format and rebuild the pack. An added
  optional field or line kind needs no sweep over all maps: the nightly run converts every one.

## Map-facing names

- A renamed content name keeps its old one in `CONTENT_NAME_ALIASES`, in the same commit. It needs no format
  step.
- Aliases and validation reach only the places `forEachScriptName` (`validate/content.ts`) walks, and for
  people and monsters `forEachScriptFigure` (`validate/figures.ts`). Add a new field that holds a name there.
- Spellings of the original belong in `packages/map-import`, not in the aliases.

## Map format migration

A step (`migrate/v<N>.ts`, listed in `FORMAT_STEPS`) lifts format `N - 1` to `N` before any schema has
checked the documents. So a step:

- accepts any JSON: it rewrites the shape it expects and leaves the rest. A throw makes the map
  `version.unliftable`;
- carries its own rename tables and never reads `ir.json`, the pack or asset bytes, which change after it;
- works on a whole map and on a room copy, which has no sub-maps;
- writes the next format into every document's header, since mixed formats are refused.

Code outside `migrate/` reads the current version only.
