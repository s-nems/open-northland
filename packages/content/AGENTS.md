# Content package contract

`packages/content` adapts the generated game files and the committed fallback catalog to the sim,
render and audio: loaders and pure joins per kind (`ir/`, `gui/`, `audio/`, `map/`, `*-gfx/`,
`sprite-sheet/`, `atlas-sheet/`), the map sources and installed-map stores (`map-source/`), map
transfer between players (`transfer/`), the import of original maps (`local-import/`), and in
`catalog/` the gameplay ids and rosters the sandbox and the joins read. The root
[`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- It builds on `@open-northland/platform`, `@open-northland/i18n` and the engine packages, never on
  `@open-northland/ui`, `@open-northland/world`, `@open-northland/client-shell`,
  `@open-northland/world-view` or the app: a join that needs a game rule or a HUD model takes it from
  its caller.
- `catalog/` imports no other folder of this package; `biome.json` refuses it.
- The generated files it loads live in the repository root's ignored `content/`, which the dev
  server and builds serve; this package holds code and the project-owned marker art in
  `assets/markers/` only.
- `url.ts` reads `__CONTENT_PREFIX__` and `map-source/api.ts` reads `__API_URL__`, both defined by
  `packages/app/vite.config.ts`.
- The workers of `atlas-sheet/`, `transfer/` and `local-import/` start through
  `new Worker(new URL(..., import.meta.url))` beside their client; Vite bundles them from this
  package's source.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`.

## Loading

- Keep network loading separate from pure joins, so joins test headlessly.
- Load generated content (`/ir.json`, `/bobs/atlases.json`) through `net.ts` or `contentFetch`,
  validated with `@open-northland/data` schemas. Browser URLs (`img.src`, textures, audio), the
  app's included, wrap paths in `contentUrl(path)` (`url.ts`) so `/c/<hash>/` builds resolve.
- Catalogue API: `?api=`, else `ON_API_URL`, else `DEFAULT_API_URL` (override explicitly for local
  `http://127.0.0.1:8790`).

## Map sources

Resolve maps through `map-source/`, joining `maps-index.json` with installed maps and providing
each map's `fetch` (installed web maps live in IndexedDB, never at network `/maps/<id>`):

- Editor records (`source: 'editor'`) store loose files without an archive, play in every build of
  their format, and count against no web storage budget.
- Only the store reads stored map files; older formats are served lifted (`served-files.ts`, covered
  in `packages/app/test/content/map-source/format-rehearsal.test.ts`). Stores preserve every file
  accepted by `isMapFileSuffix` so newer-format maps stay whole.
- Editor record fingerprints, rows, languages and `editor.check` are a rebuildable cache
  (`relist.ts`); an unreadable row never hides the map.
- Bumping `INSTALLED_MAP_RECORD_VERSION` adds a `RECORD_STEPS` step and unit test. Unreadable
  records stay untouched with their files unless `reproducibleRecord` marks them rebuildable.

## Tests

`test/` mirrors `src/`; `test/support/` holds the map, envelope and atlas fixtures and the Knowledge
window's content set that the tests of the packages above share. A test that also needs the sandbox
of `@open-northland/world`, the map editor or the app's scenes or menu code stays in
`packages/app/test/` at the path of the content module it covers.
