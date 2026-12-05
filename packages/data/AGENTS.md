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
- This package contains data rules and pure helpers. It does not import the map format, app, sim,
  render, browser, or Node I/O code.
- Any change to a schema the IR holds bumps `IR_VERSION`, a new lane included; the map format and
  the base types only it reads follow `MAP_FORMAT_VERSION` (`packages/map-format/AGENTS.md`).
- The bounds and base types the map format shares with the IR's module rows, `opennorthland.json`
  and the map listing live here (`map-modules/limits.ts`, `map-modules/meta-fields.ts`,
  `schema/maps/ids.ts`, `schema/maps/values.ts`).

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
- `src/` root: lookups and pure helpers over parsed content, the content joins a map's names resolve
  through, the exact resolver of a building's set, type, variant and stage, a pair's default look and
  the look a variant takes in another pair (`building-looks.ts`), the table of the people and monsters a map may name with both ways between a
  name and the tribe and job the content plays it as (`people-table.ts`), the job a person is played as
  from the IR's person lanes (`played-job.ts`) and the own-people rule of a stored tribe with the membership of the person a figure makes (`own-people.ts`), the base64 byte pair that map lanes and the network codecs share,
  and the lattice geometry the sim and the editor share (footprint offsets, ground lattice, map-point
  distance, rank spacing).

Tests mirror `src/`; `test/schema/` holds the schema tests flat.

## Verification

Add schema and cross-reference tests at the smallest failing path. Schema changes also run the normal
gates and `npm run test:pipeline`; consumers of real generated rows run `npm run test:content`.
