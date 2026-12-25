# API server contract

Configuration, endpoints, limits, storage and report rules are in [`API.md`](../../docs/API.md).

- Types a client reads belong in `packages/data`. The upstream catalogue's own schema stays in `catalog/`,
  so an upstream change does not reach players' games.
- Decode in `packages/formats` and convert through `packages/map-import`, which the asset pipeline and the
  browser's own-map import share. A fix made here alone would convert the same map differently elsewhere.
- Everything the server downloads or receives is untrusted: bound its size and time before and while
  reading it, and never fetch an address a client names.
- The public writes are bug reports, accounts and, for signed-in players, tickets and reports of ranked games; the
  owner decided on each. Any other write needs its own decision by the owner. Bug reports are never deleted to
  make room.
- Matches come from the operator's relays alone, over `ranked/link/`, whose signature is checked before a body is
  read. The shapes and limits are `net-protocol`'s. A route there answers a repeated call as the first.
- A stored recording is evidence for the operator alone: no route gives it out, and it changes only when a deleted
  account is taken out of it, by `ranked/recordings/recording-lines.ts`, which needs a case for every kind of line.
- The server itself never runs the simulation: a recording is a stranger's file, so it is played in the process of
  `ranked/rerun/child/`. Only that folder may import `sim`, `world` and `content`, and it is bundled
  by `scripts/bundle-rerun.mjs`, so no other file may import from it.
- A client's address is neither stored nor logged; limits key on a keyed hash of it in memory.
- Whoever needs to know who asks calls `sessionOf` or `requireSession` of `auth/`, which knows nothing of
  its users. With accounts switched off it finds nobody, so a route behind it is shut without a check of its
  own. A route with credentials goes through `http/json-routes.ts`, where the origin, body and error rules live.
  `server.ts` keeps the public reads open to every origin.
- The database is players' own data. A released migration never changes: add the next one. What must hold
  together is written in one `transaction`, and what was read before an `await` is checked again after it.
- `AccountStore.erase` is the one way to delete an account: it also keeps the list that a database put back
  from a copy needs.
- Ratings, places and standings come from the settled matches of a season alone, and only `ranked/matches.ts`
  writes them. Ranked play knows accounts by id and reads their names each time; `auth/` knows nothing of it.
- `node:sqlite` is used as Node 22 has it, which the image runs.
- A failed sync or conversion keeps the last good result. Publish a new one whole, by an atomic replace,
  because readers may hold the old files open.
- Tests use synthetic pages and archives, never a live host or a local cache.
