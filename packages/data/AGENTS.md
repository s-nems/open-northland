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
  `src/map-format/` follows `MAP_FORMAT_VERSION` ("Map format migration" below). The map format owns
  its own schemas and defaults (`src/map-format/modules.ts`, `src/map-format/defaults.ts`, the meta's
  room defaults) and imports no balance constant of the IR's, so a change to the IR's module rows
  changes no stored map. The IR's module rows read their bounds from the format's
  `src/map-format/module-limits.ts`, and a map folder's `opennorthland.json` takes the format's own
  schema or bound for every field the import stores (`src/map-format/meta-fields.ts` for the meta's). A schema or table the format still imports from outside (colour
  names, weather kinds, hypertext alignment, the mission tables its rule lines are built from) is part
  of the format: the contract test names a change to it like any other.

## Layout

- `src/schema/`: zod schemas by domain (`actors/`, `economy/`, `maps/`, ...) and `IR_VERSION`.
- `src/fingerprint/`: content and state identity hashes.
- `src/cross-references/`: the load-time dangling-reference check and its helpers.
- `src/missions/`: the goals and results the game runs, and the decoding of an original script line
  into one, which only a conversion uses. `src/names/`: personal-name tables.
  `src/catalog/`: committed tables no source file supplies.
- `src/script-lines/`: a map script's section lines read into rows (roster, lobby, goals, papers,
  permissions, trades, weather, `[AIData]`), the extractor's reader; the map format's lowering fills
  the same rows (`ScriptRows`) from typed fields. A source says how it spells a number (`TokenCode`).
- `src/map-modules/`: the game's rows of the rules a map adds to its script (siege, gear schedule,
  death drops), each module versioned on its own, naming content by slug and text by map string id;
  the schema of a map folder's `opennorthland.json` (modules, mode, game, author, room defaults, object
  edits, added people); and the check that modules fit a map and its content. A lowered script holds them in
  `MapScript.modules`.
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
  script document to the script and authored units (`LoweredMapScript`, `TerrainEntities`), names joined
  through the content joins and the format's own names written as the game's rows name them. It refuses with
  `ScriptNotLowered`, a reason and a path, and never with a raw error; and a briefing page, made in
  the editor or converted, to the hypertext blocks the mission book reads.
- `src/` root: lookups and pure helpers over parsed content, the content joins a map's names resolve
  through, and the base64 byte pair that map lanes and the network codecs share.

Tests mirror `src/`; `test/schema/` holds the schema tests flat. `test/fixtures/map-format/v<N>/` holds
the contract and the corpus of format version N, which `test/support/map-format/` writes and
`test/map-format/fixture.test.ts` compares with the code (MAP-FORMAT.md "Changing the format"); the
corpus's rule lines are written by hand in `test/fixtures/map-format/corpus-lines.json`. A commit that
changes the current, unreleased version writes it again in the same commit with
`npx tsx packages/data/test/support/map-format/write.ts`, which keeps the asset files and never writes
a released version.

## Map-facing names

The names a map document holds (`mapContentNames`, `src/map-format/content-names.ts`) are the format's
public API from release 0.9.0: a name is never renamed or removed. A rename adds the old name to
`CONTENT_NAME_ALIASES` (`src/map-format/content-aliases.ts`) in the same commit, which the names view
carries. It works as a migration: `validateMap` returns the documents with current names
(`currentNames`, which merges a terrain dictionary's repeats), lowering writes them (`currentScript`,
`currentTerrain`), and the importer passes the table to `contentJoins`, so a pack-side rename needs no
format step. The original's
spellings the pack fixed before 0.9.0 live in `packages/map-import`, which alone passes them to the
joins: a map of the format holds none of them. Where stage 7 finds a name,
`forEachScriptName` (`src/map-format/validate/content.ts`) says, and the alias rewrite walks the same
places.

## Map format migration

Until release 0.9.0 ships, version 1 changes like any persisted format. From then on, a release that
changes the map documents does this once, before it ships:

- Raises `MAP_FORMAT_VERSION` by one, at the first change after the release that added it to
  `RELEASED_MAP_FORMATS`; until the next release ships, the new version changes without a step.
- Adds one step from the previous released version, `src/map-format/migrate/v<N>.ts`: a function
  (`FormatStep`) from the whole map's version `N - 1` documents, as JSON by document name, to version
  `N`, headers included, listed in `FORMAT_STEPS` (`migrate/steps.ts`).
- Keeps the continent rule: it is part of the format's meaning. A release that must change it adds,
  in its step, a field naming the rule an older map was made under, and keeps that rule's code. The
  brightness and roughness rules are engine behaviour a release may change with no step; a map's
  stored exceptions stay absolute values (MAP-FORMAT.md "Stored and computed lanes").
- Keeps the corpus of every released version: `v<N - 1>/` is frozen by the digest of its
  `SHA256SUMS`, which `RELEASED_MAP_FORMATS` pins, and `v<N>/` is written beside it. The corpus test
  lifts every older corpus: each map must read, be accepted or refused as before, and lower to its
  `lowered.json` or to a play change acknowledged in `PLAY_CHANGES`; the step's own test lifts mutated
  copies of it (a key dropped, a type changed, a list emptied) without a throw.

A step keeps to this contract, since it runs on documents nothing has checked but their format:

- Total over any JSON: it rewrites what has the shape it expects and leaves the rest as it is, for the
  shape stage to name. A step that throws refuses the map (`version.unliftable`), which stays stored
  and exportable.
- Pure and linear in its input. It carries its own rename tables for the format's own names and reads
  neither `ir.json` nor the data pack, nor an asset's bytes; a content name the pack renamed is an
  alias ("Map-facing names"), never a step.
- Whole-map or room copy: a room copy holds no sub-map, so a step never needs one to lift the main map.
- It may add, drop or rename a document. A document the new version adds reads as empty when the
  older map has nothing to fill it with; a dropped document's suffix keeps its meaning, so a store
  still hands an older map's file to the step.

Reading is in one order everywhere. Two things are the same in every version and never change. The
version envelope (`version.ts`: the meta file is JSON with `header.format`, an integer, and
optionally `identity.saved.release`, a release's name by `RELEASE_PATTERN`) is read first: a newer
map is `version.newer` whatever else it holds. The file name syntax (`isMapFileSuffix` in
`files.ts`: documents `.json` and `.<name>.json`, a sub-map's after `.sub-<id>`, assets
`.asset-<id>.<extension>`, kept copies) is what a store accepts, so a map of a format with other
documents is kept whole; which names are this version's documents and assets `documentOfSuffix`
and `assetOfSuffix` say. A step's output must name the next format in every document, or the map
is `version.unliftable`; a map in the current format is handed to no step, so a reader of
documents a store already lifted lifts nothing. A format below 1 is no older version: its header
does not read. `validateMap`
then lifts an older map before its parse stage reads a header or asks for a document, and refuses
documents of different formats (`version.mixed`). A store lifts the same way where it serves a stored
map (`liftedStoredMap`), so no reader of stored files meets an older format; `placedDocument` and the
document schemas read the current version only. `validateMap`, `liftedMap` and `liftedStoredMap`
take the step list, which `test/support/rehearsal-format.ts` stands a format 0 in for.

## Verification

Add schema and cross-reference tests at the smallest failing path. Schema changes also run the normal
gates and `npm run test:pipeline`; consumers of real generated rows run `npm run test:content`.
