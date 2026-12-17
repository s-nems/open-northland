# World package contract

`packages/world` builds and runs a playable world without a page: the sandbox's content set, the
playable world builders the game and the editor's preview share (`game/world/`), snapshot readers
(`game/snapshot/`), map facts and match and seat setup (`game/map/`, `game/match/`), the names of
buildings, vehicles, jobs and rewards, the session hosts (`session/`) with the save and replay
formats they write (`session/save-files/`), and the diagnostics a worker records (`diag/`). The root
[`AGENTS.md`](../../AGENTS.md) applies.

## Boundary

- It builds on `@open-northland/platform`, `@open-northland/i18n`, `@open-northland/content` and the
  engine packages, never on `@open-northland/ui`, `@open-northland/client-shell`,
  `@open-northland/world-view` or the app: no DOM control, page or route lives here, so the sim and
  relay workers stay free of them.
- `game/` is below `session/`: `biome.json` refuses an import of `session/` from `game/`.
- `game/world/` and `session/worker/map-world-boot.ts` assemble what every peer must build alike:
  `biome.json` refuses interface text there, which differs by player, and the app's
  `test/world-setup-hygiene.test.ts` refuses a clock or a random draw.
- Both ends of the sim worker's messages live in `session/worker/`. Of the relay worker, the protocol,
  the worker's end and the page's mirror of the client state live there; the connection that posts and
  handles its messages stays in the app's `net/`, because it reports through the page.
- Exports resolve as `@open-northland/platform`'s do: `src/` for Vite and Vitest, `dist/` under
  `node`.

## Sessions

- The runtime reads the world exclusively through `session/` `SessionHost`. Per-frame reads run
  synchronously off a delta-fed `SnapshotMirror` and host facts (retaining a snapshot past the next
  tick copies its entity list). Request-shaped reads and probes return Promises of cloneable data;
  synchronous callers read via `LastAnswerCache` and include the cache version in memo keys, while
  clicks and orders await fresh answers.
- `Simulation` is constructed and typed only by the hosts `biome.json` lists: here `game/sandbox/`,
  `game/world/`, the inline host and `session/worker/`'s serving code; in the app its entry world
  builders and scenes; in `@open-northland/editor-ui` the editor's world worker (`view/world/`).
  The inline host serves scenes and tests; the app's `entries/shot.ts` and one-off sims (such as
  sub-mission restore checks) step `Simulation` directly without a host.
- Assemble worlds from the session descriptor alone, never the local seat, so relayed peers enqueue
  identical setup.

## Snapshots

- Read a building's house via `houseOf` (`game/snapshot/house.ts`). Placements carry a look, and
  building art resolves by look, never by tribe (`building-gfx/look-art.ts` in
  `@open-northland/content`).
- `actorsOf` and the group readers in `game/snapshot/base.ts` read the mirror's indexes; the app's
  contract says how per-frame readers use them.

## Tests

`test/` mirrors `src/`; `test/support/` holds the snapshot, authored-entity, script and canonical
entity fixtures the app's and the world view's tests share. A test that also needs the app's scenes,
entries, HUD or routes stays in `packages/app/test/` at the path of the module it covers.
