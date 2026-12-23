# Content package contract

Loads the generated game files and joins them for the sim, render and audio; holds the fallback catalog
and the map stores. A join that needs a game rule or a HUD model takes it from its caller. Keep loading
apart from pure joins, so joins test without a network.

- Fetch generated files through `net.ts` or `contentFetch`, and wrap a path the browser loads itself
  (an image, a texture, audio) in `contentUrl`: builds serve content under `/c/<hash>/`, and a bare path
  works only in development.
- The web app calls the public catalogue API by default. Point local work at your own server with `?api=`
  or `ON_API_URL`.

## Map stores (`map-source/`)

A map made in the editor is its author's only copy; a download or a conversion can be made again.

- Only the store reads stored map files; it serves an older format lifted. Everyone else resolves a map
  through its source's `fetch`, since an installed map has no `/maps/<id>` on the network.
- The store keeps every file `isMapFileSuffix` accepts, known to this build or not, so a map of a newer
  format stays whole.
- Editor maps are stored as loose files, need no archive, and stay outside the web storage budget.
- What a record caches of an editor map (fingerprint, list row, languages, check) can be rebuilt. A row
  that cannot be read never hides the map.
- A bump of `INSTALLED_MAP_RECORD_VERSION` adds a `RECORD_STEPS` step. A record this build cannot read
  stays stored with its files unless `reproducibleRecord` says the map can be made again.
