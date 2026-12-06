# Map format package contract

`packages/map-format` owns the versioned documents of a map: their schemas and lane codec, the
loader's check, lowering to the world build, computed lanes and format steps. The root
[`AGENTS.md`](../../AGENTS.md) applies; the documents are
[`docs/formats/MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md).

## Boundaries

- Imports `@open-northland/data` and pure libraries only, never the app, sim, render, editor, browser
  or Node I/O code.
- A schema change follows `MAP_FORMAT_VERSION` ("Map format migration"), not `IR_VERSION`.
- The format owns its schemas and defaults and imports no IR balance constant.
- A table the format imports from outside (colour names, weather kinds, hypertext alignment, mission
  tables, the bounds and base types in data) is part of the format: the contract test names a change
  to it.

## Layout

One entry, `@open-northland/map-format` (`src/index.ts`), lists the public names; tests import by
relative path and mirror `src/`.

- `src/` root: the common types and the whole map: ids, header, canonical form, defaults, list
  bounds, a map's files, assets and picture reading, the meta document, rules fingerprint, version.
- `content/`: the pack names a map may hold, the alias rewrite, the conversion view.
- `terrain/`: the terrain document, its lanes decoded and encoded, the lane codec, ground materials.
- `script/`: the script document, a building's and a person's identity, typed lines and their kinds,
  masks, computer seats. The own-people rule of a stored tribe is data's (`own-people.ts`), which the
  people table reads too.
- `modules/`: the script's modules, their fit paths and their texts.
- `texts/`: the texts and briefing documents, and the documents read in the format's own shape.
- `derive/` computed lanes, `validate/` the loader's check, `lower/` to the world build, `migrate/`
  format steps.

`test/fixtures/v<N>/` is format N's contract and corpus (MAP-FORMAT.md "Changing the format"); a
change to the unreleased format rewrites it with `npx tsx packages/map-format/test/support/write.ts`.

## Map format

- `src/` stays integer-only and deterministic: the sim reads two derived lanes, and the sim hygiene
  scan covers the package.
- Every document schema passes through `boundedLists` (`bounded.ts`); a new long list states its
  length there and in MAP-FORMAT.md.
- `validate/` never throws and reads content only through `content/names.ts`.
- `lower/` refuses with `ScriptNotLowered` (a reason and a path), never a raw error.

## Map-facing names

The rule is MAP-FORMAT.md "Content names".

- A rename adds the old name to `CONTENT_NAME_ALIASES` in the same commit; `validateMap` and lowering
  return current names (`currentNames`, `currentScript`, `currentTerrain`), so it needs no step.
- Spellings of the original fixed before 0.9.0 live in `packages/map-import` alone.
- The alias rewrite walks the places `forEachScriptName` (`validate/content.ts`) lists.
- A person or monster is read through `forEachScriptFigure` (`validate/figures.ts`) wherever a document
  names one, and lowered through `peopleIndex()`, the hero profession through the job `PROFESSION_JOBS`
  names it by, which no hero's own name reaches; nothing else joins an identity to a job.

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
