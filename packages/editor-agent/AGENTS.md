# Editor agent package contract

`packages/editor-agent` is the headless tool layer an LLM agent calls to read and edit the map open
in the editor. A host (the desktop app's page, or a Node harness) builds its ports and serves its
tools. The root [`AGENTS.md`](../../AGENTS.md) and [`packages/editor/AGENTS.md`](../editor/AGENTS.md)
apply.

## Boundary

- Imports `@open-northland/editor`, `map-format`, `data` and `zod` only. Never the app, the sim,
  render, the DOM or Node I/O: it runs in a browser page and in Node.
- What it needs of the host comes through the ports (`src/ports/`), typed against editor and
  map-format types. A port is added when a tool needs it, not ahead.
- Every edit goes through the editor's commits and history, as the player's edits do.

## Words

- Everything the agent reads is English and lives here: tool text, keys, refusals, the response
  header. The rule vocabulary and catalogue texts come in English through the words port. Map labels
  and texts stay in the author's languages; on a map with several, the header names the main language
  once and a text read in another says so where it is quoted.
- A tool description says its purpose, the first-call arguments, one example and the catalogue
  concepts holding the rest; the fine print lives in those concepts, and a refusal names the concept
  to read. A line every answer would repeat is said once: in the server instructions, or once a
  session (`session.kept`).
- A refusal has a stable `code` and a message saying what would work.

## Session

The layer keeps no state but one session per host (`src/session/`): the open map, its rev, the
layer's own undo steps and, per scope, the rules, things, texts, pages and players' parts (seats,
plans, stances, start lists, modules, and on the main map the ending and the mode) as it last saw or
wrote them, so the response header reports the player's edits and undos and never the layer's own.

## Layout

One export per folder (`@open-northland/editor-agent/<folder>`) from its `index.ts`. Tests mirror
`src/` under `test/`; `test/support/agent-map.ts` builds the ports from the editor's fixtures, and
`test/support/terrain-map.ts` a map with a hand-made placement ground for the terrain tools.

- `budget/`: the response budget and hard cap, list cursors bound to the call that issued them, and
  the paged list renderer.
- `call/`: how a tool call starts and answers: the open map, its scope, the header, refusals.
- `catalogue/`: what the agent looks up to write a line, a plan row or a recipe: every kind with its
  signature, template and a schema-valid example, the data pack's names, traits, concepts (how rules
  run, and in `tool-concepts.ts` the fine print of each tool's arguments), and the search over them.
- `edits/`: the `apply_edits` tool: a batch of ops validated whole and committed as one undo step,
  one handler per entity type (`rule`, `folder`, the script things rules name, `text`, briefing
  `page`s in `pages/`, `check` for the warnings the author marks intended, and in `players/` the
  `stance`, `ending`, `module`, `start` and a seat's `plan`, whose row ops in `players/plan/` edit one
  row at a time through the editor's plan functions), the line ops that edit one rule's lines in
  place, every refusal code with its meaning in `codes.ts`. A recipe op (`recipes/`) runs the editor's
  recipe on the scope with a stand-in for each thing the batch creates before it (`stub.ts`), and
  turns what it wrote into plain ops appended to the batch (`plain-ops.ts`), so names, refusals, the safety net and the one undo step
  are the batch's own; `recipes/table.ts` holds each recipe's params, readers and catalogue text, and
  refuses by name the recipes it does not run, saying what to write instead. A point or area written where nobody may
  stand earns a note naming the nearest node that takes a person; a plan earns notes on rows the game
  would not run as written, and the rules and units a batch writes notes on a mission that cannot
  work (`mission-notes.ts`). Before committing, the format's identity, reference, content-name and fit
  stages run on the map before and after the draft, and a refusal the batch adds refuses it.
- `players/`: `read_players` (seats, stances, the ending in the editor's terms, modules, start lists,
  a seat's plan with each row's index, id and sentence), and the texts and etags the player
  writes in `edits/players/` share with it.
- `ports/`: what the host gives the layer. The placement port gives each scope's ground as the
  editor's placement reads it (`StartGround`, the walking ground, the bare ground); it is async, null
  while the host has not built it, and the host keeps it per the documents it was built from.
- `reads/`: the read tools (`get_map_overview`, `read_script`, `find_things`, `search_catalogue`,
  `get_problems`) with their argument schemas and descriptions, read_script's flow of rules
  (`flow.ts`), and the continents the overview derives from the terrain.
- `script/`: a rule as the agent reads and writes it (pacing folded into `repeat`, and back), etags,
  rule sentences with ids, and the stored sizes that mean the whole map (`whole-map.ts`).
- `spots/`: `find_spots`, the source of every node a write takes: the nodes nearest an anchor where a
  person, a building, a vehicle, a point or an area fits by the editor's own placement, with the walk
  flood for `reachable_from`, and why none fits.
- `terrain/`: `read_terrain` (a node in full, an area's counts, a character grid), the anchors both
  terrain tools take, the scope's lattice and the fit of each unit kind on a node.
- `session/`: the response header, player edit detection, scope parsing and qualified ids.
- `tools/`: the one tool registry a server and the eval harness serve (`AGENT_TOOLS`, `callTool`),
  the server's name and instructions.
- `words/`: the query tokens, the nearest-name helpers every refusal uses, and reading a text in a
  language.
