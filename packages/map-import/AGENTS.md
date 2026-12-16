# Map import package contract

`packages/map-import` lifts an original map folder or archive into map-format documents. The inverse,
lowering documents to the game's rows, lives in `packages/map-format/src/lower/`; both sides read
data's constants and tables. The root [`AGENTS.md`](../../AGENTS.md) applies; the documents are
[`MAP-FORMAT.md`](../../docs/formats/MAP-FORMAT.md) and the source folder
[`MAP-FOLDER.md`](../../docs/formats/MAP-FOLDER.md).

## Boundary

- Imports `@open-northland/data`, `@open-northland/map-format`, `@open-northland/formats` and the
  archive decoders only. No `node:` module, DOM, app, sim or render: the browser, the desktop app, the
  api and the asset pipeline run the same code (`test/browser.test.ts` bundles it).
- What needs a host comes from the caller: the Opus encoder, the unrar WebAssembly and the content tables.

## Layout

- `archives/` opens an archive into a file tree, `terrain/` lifts `map.dat`, `script/` lifts the
  script and reports every line it changed, dropped or lost (`report.ts`).
- The top level reads the folder (`tree.ts`, `layout.ts`, `folder.ts`) and converts it (`convert.ts`,
  `sub-maps.ts`, `additions.ts`, translation `overlays.ts`). `documents.ts` gathers the texts,
  pictures and recordings into documents and assets (`meta`, `briefing`, `text`, `voices`,
  `recording`, `pictures`, `minimap`). `index-entry.ts` builds the maps-index row; `limits.ts` holds
  the import bounds.
- `map-zip.ts` writes and reads a map's zip; `format-files.ts` knows a map format's file by its path,
  in a zip or a picked folder; `map-versions.ts` names a version's file and reads what
  its zip says of itself; `map-compare.ts` tells how two copies of one map id stand to each other;
  `file-name.ts` makes a text a file name every common file system takes.
