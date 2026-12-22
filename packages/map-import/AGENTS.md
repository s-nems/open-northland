# Map import package contract

`packages/map-import` lifts an original [map folder](../../docs/formats/MAP-FOLDER.md) or archive into
[map documents](../../docs/formats/MAP-FORMAT.md). The browser, the desktop app, the API and the asset
pipeline run the same code.

- What needs a host comes from the caller: the Opus encoder, the unrar WebAssembly, the content tables.
- The lift reports every script line it changed, dropped or lost (`script/report.ts`); do not skip one
  silently.
- The way back, from documents to the game's rows, is `packages/map-format/src/lower/`. Change both sides
  when the meaning of a line changes.
- Converted maps are converted again, not migrated, so a fix here needs no format step.
