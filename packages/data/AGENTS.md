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
  `src/map-format/` follows `MAP_FORMAT_VERSION` ("Map format migration" below).
  `mapModuleSchemas` in `src/map-modules/schema.ts` builds the modules of both, so a change to a module
  schema bumps `IR_VERSION` and follows `MAP_FORMAT_VERSION`.

## Layout

- `src/schema/`: zod schemas by domain (`actors/`, `economy/`, `maps/`, ...) and `IR_VERSION`.
- `src/fingerprint/`: content and state identity hashes.
- `src/cross-references/`: the load-time dangling-reference check and its helpers.
- `src/missions/`: mission goal and result decoding. `src/names/`: personal-name tables.
  `src/catalog/`: committed tables no source file supplies.
- `src/script-lines/`: a map script's section lines read into rows (roster, lobby, goals, papers,
  permissions, trades, weather, `[AIData]`), the one reader the extractor and the map format's
  lowering share; a source says how it spells a number (`TokenCode`).
- `src/map-modules/`: the rules a map adds to its script (siege, gear schedule, death drops), each
  module versioned on its own, naming content by slug and text by map string id; the schema of a map
  folder's `opennorthland.json` (modules, mode, room defaults, object edits, added people); and the
  check that modules fit a map and its content. A lowered script holds them in `MapScript.modules`.
- `src/map-format/`: the map documents the editor saves and the game loads, with their lane codec,
  versioned by `MAP_FORMAT_VERSION` apart from `IR_VERSION`; imported as
  `@open-northland/data/map-format`, beside the IR's own map schemas in the package root. Also the
  conversion view, the few IR rows a converter lifts an original map with, the ground material
  rules it lifts by, and the rules fingerprint listings and rooms identify a map by
  (`fingerprint.ts`). `derive/` computes the lanes a map does not store (continents, slope shade,
  roughness), whole or at one cell or box of nodes through the same rule; the simulation reads two
  of them, so `src/map-format/` stays integer-only and deterministic, and the sim hygiene scan
  covers it. Every document schema passes through `boundedLists`
  (`bounded.ts`), which caps each list at its own `.max()` and stops checking one whose entries keep
  failing: a new long list states its length there and in MAP-FORMAT.md. `validate/` is the loader's
  check of a map's files, a file per stage or stage group, with the reason and warning ids in
  `findings.ts`; it never throws, and it reads content only through the names view of
  `content-names.ts`. `lower/` lowers the documents to what the world build reads: a terrain
  document to the game's in-memory terrain (`TerrainMapFile` in `src/schema/maps/terrain/`), a
  script document to the script and authored units (`MapScript`, `TerrainEntities`), names joined
  through the content joins and kept lines read back through `src/script-lines/`. It refuses with
  `ScriptNotLowered`, a reason and a path, and never with a raw error; and an editor's briefing
  page to the hypertext blocks the mission book reads.
- `src/` root: lookups and pure helpers over parsed content, the content joins a map's names resolve
  through, and the base64 byte pair that map lanes and the network codecs share.

Tests mirror `src/`; `test/schema/` holds the schema tests flat. `test/fixtures/map-format/v<N>/` holds
the committed map of format version N, which `test/map-format/fixture.test.ts` reads byte for byte. A
commit that changes the current, unreleased version's documents writes its map again in the same
commit with `npx tsx packages/data/test/support/map-format-fixture.ts`, which keeps its two asset files.

## Map format migration

Until release 0.9.0 ships, version 1 changes like any persisted format. From then on, a release that
changes the map documents does this once, before it ships:

- Raises `MAP_FORMAT_VERSION` by one; until the release ships, the new version changes without a step.
- Adds one step from the previous released version, `src/map-format/migrate/v<N>.ts`: a pure
  function (`FormatStep`) from the whole map's version `N - 1` documents, as JSON, to version `N`,
  headers included. It carries its own rename tables and never reads `ir.json`; a changed
  computed-lane rule writes the exceptions that keep old values. It is listed in `FORMAT_STEPS`
  (`migrate/steps.ts`).
- Keeps the fixture of every released version: `v<N - 1>/` is frozen and `v<N>/` is written beside
  it. A test lifts every older fixture and compares it with the current one.

`validateMap` runs the steps between its version and shape stages, so every reader of a stored map
lifts it. A format below 1 is refused at the parse stage, its header unread; a newer one at the
version stage; an older one no chain of steps lifts at the shape stage. `placedDocument` reads a
single document of the current version only.

## Verification

Add schema and cross-reference tests at the smallest failing path. Schema changes also run the normal
gates and `npm run test:pipeline`; consumers of real generated rows run `npm run test:content`.
