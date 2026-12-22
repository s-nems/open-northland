# Catalogue API contract

Configuration, endpoints, limits, storage and report rules are in [`API.md`](../../docs/API.md).

- Types a client reads belong in `packages/data`. The upstream catalogue's own schema stays in `catalog/`,
  so an upstream change does not reach players' games.
- Decode in `packages/formats` and convert through `packages/map-import`, which the asset pipeline and the
  browser's own-map import share. A fix made here alone would convert the same map differently elsewhere.
- Everything the server downloads or receives is untrusted: bound its size and time before and while
  reading it, and never fetch an address a client names.
- A bug report is the only public write. Reports are never deleted to make room, and a client's address is
  neither stored nor logged. Any other write needs its own decision by the owner.
- A failed sync or conversion keeps the last good result. Publish a new one whole, by an atomic replace,
  because readers may hold the old files open.
- Tests use synthetic pages and archives, never a live host or a local cache.
