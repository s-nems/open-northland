# Data package contract

`packages/data` owns the validated runtime shape of generated content. The root
[`AGENTS.md`](../../AGENTS.md) applies in full.

## Boundaries

- Schemas and cross-reference checks define the load boundary. Consumers do not re-parse the same row.
- Keep schemas strict where unknown fields indicate version drift. A lane default stands in for a lane
  a synthetic or test set omits, never for one an older pipeline did not write: the served `ir.json`
  goes through `parseGeneratedContentSet`, which rejects a document missing any lane.
- Numeric ids retain their source scope. A lookup key must include tribe, record family, or other scope
  when the source does.
- This package contains data rules and pure helpers. It does not import app, sim, render, browser, or
  Node I/O code.
- Any schema change outside `src/map-format/` bumps `IR_VERSION`, a new lane included;
  `src/map-format/` follows `MAP_FORMAT_VERSION` ("Map format migration").
- The map format owns its schemas and defaults and imports no IR balance constant. The bounds and
  base types it shares with the IR's module rows, `opennorthland.json` and the map listing live here
  (`map-modules/limits.ts`, `map-modules/meta-fields.ts`, `schema/maps/ids.ts`, `schema/maps/values.ts`).
- A table the format imports from outside (colour names, weather kinds, hypertext alignment, mission
  tables) is part of the format: the contract test names a change to it.

## Layout

- `src/schema/`: zod schemas by domain (`actors/`, `economy/`, `maps/`, ...) and `IR_VERSION`.
- `src/fingerprint/`: content and state identity hashes.
- `src/cross-references/`: the load-time dangling-reference check and its helpers.
- `src/missions/`: the goals and results the game runs, and the decoding of an original script line
  into one, which only a conversion uses. `src/names/`: personal-name tables.
  `src/catalog/`: committed tables no source file supplies.
- `src/script-lines/`: a map script's section lines as rows (`ScriptRows`), read by the extractor and
  filled by the format's lowering.
- `src/map-modules/`: a map's script modules (siege, gear schedule, death drops), each versioned on
  its own, the `opennorthland.json` schema and the module fit check.
- `src/map-format/` (`@open-northland/data/map-format`): map documents and lane codec, conversion
  view, rules fingerprint; `derive/` computed lanes, `validate/` the loader's check, `lower/` to the
  world build, `migrate/` format steps.
- `src/` root: lookups and pure helpers over parsed content, the content joins a map's names resolve
  through, the base64 byte pair that map lanes and the network codecs share, and the lattice geometry
  the sim and the editor share (footprint offsets, ground lattice, map-point distance, rank spacing).

Tests mirror `src/`; `test/schema/` holds the schema tests flat. `test/fixtures/map-format/v<N>/` is
format N's contract and corpus (MAP-FORMAT.md "Changing the format"); a change to the unreleased
format rewrites it with `npx tsx packages/data/test/support/map-format/write.ts`.

## Map format

- `src/map-format/` stays integer-only and deterministic: the sim reads two derived lanes, and the sim
  hygiene scan covers the folder.
- Every document schema passes through `boundedLists` (`bounded.ts`); a new long list states its
  length there and in MAP-FORMAT.md.
- `validate/` never throws and reads content only through `content-names.ts`.
- `lower/` refuses with `ScriptNotLowered` (a reason and a path), never a raw error.

## Map-facing names

The rule is MAP-FORMAT.md "Content names".

- A rename adds the old name to `CONTENT_NAME_ALIASES` in the same commit; `validateMap` and lowering
  return current names (`currentNames`, `currentScript`, `currentTerrain`), so it needs no step.
- Spellings of the original fixed before 0.9.0 live in `packages/map-import` alone.
- The alias rewrite walks the places `forEachScriptName` (`validate/content.ts`) lists.

## Map format migration

The procedure is MAP-FORMAT.md "Changing the format". A step is `migrate/v<N>.ts`, a `FormatStep` from
format `N - 1` documents (JSON by name, headers included) to `N`, listed in `FORMAT_STEPS`. A step runs
on unchecked documents, so it is:

- total over any JSON: it rewrites the shape it expects and leaves the rest; a throw is
  `version.unliftable`, and the map stays stored and exportable;
- pure and linear: its own rename tables, never `ir.json`, the pack or asset bytes; a pack rename is
  an alias, never a step;
- whole-map or room copy alike (a room copy has no sub-map);
- free to add, drop or rename a document, but must name the next format in every document;
- tested by lifting mutated corpus copies (a key dropped, a type changed, a list emptied) without a
  throw.

Reading order:

- The version envelope (`version.ts`) is read first: a newer map is `version.newer` whatever else it
  holds.
- `validateMap` and stores (`liftedStoredMap`) lift an older map before anything else reads it, and
  refuse mixed formats (`version.mixed`); `placedDocument` and the schemas read the current version
  only.
- `test/support/rehearsal-format.ts` stands in a format 0 for the step list.

## Verification

Add schema and cross-reference tests at the smallest failing path. Schema changes also run the normal
gates and `npm run test:pipeline`; consumers of real generated rows run `npm run test:content`.
