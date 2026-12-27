# API server contract

Configuration, endpoints, limits, storage and report rules are in [`API.md`](../../docs/API.md).

- Types a client reads belong in `packages/data`. The upstream catalogue's own schema stays in `catalog/`,
  so an upstream change does not reach players' games.
- Decode in `packages/formats` and convert through `packages/map-import`, which the asset pipeline and the
  browser's own-map import share. A fix made here alone would convert the same map differently elsewhere.
- Everything the server downloads or receives is untrusted: bound its size and time before and while
  reading it, and never fetch an address a client names.
- The public writes are bug reports, accounts and, for signed-in players, tickets and reports of ranked games. Any
  other needs the owner's decision. Bug reports are never deleted to make room.
- A route with credentials goes through `http/json-routes.ts`, where the origin, body and error rules live, and asks
  `requireSession` of `auth/` who it is. That also shuts it while accounts are switched off.
- A client's address is neither stored nor logged. Limits key on a hash of it in memory.
- Matches come from the operator's relays alone, over `ranked/link/`: signature first, body after. A route there
  answers a repeated call as the first.
- A recording is evidence for the operator: no route gives it out. A new kind of line needs a case in
  `ranked/recordings/recording-lines.ts`: a recording with a line unknown there is dropped whole once a player of
  it deletes the account.
- A recording is also a stranger's file, so the server never runs the simulation. `ranked/rerun/child/` does, in a process
  of its own: only that folder imports `sim`, `world` and `content`, and nothing outside imports from it.
- A released migration never changes: add the next one. Write what belongs together in one `transaction`, and check
  again after an `await` what was read before it.
- Delete an account through `AccountStore.erase` alone: it keeps the list a restored database needs.
- Only `ranked/matches.ts` writes ratings, places and standings, always anew from the season's settled matches.
- `node:sqlite` is used as Node 22 has it, which the image runs.
- A failed sync or conversion keeps the last good result. Publish a new one whole, by an atomic replace,
  because readers may hold the old files open.
- Tests use synthetic pages and archives, never a live host or a local cache.
