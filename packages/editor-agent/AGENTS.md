# Editor agent package contract

The headless tools an AI agent calls to read and edit the map open in the editor. It runs in a browser
page and in Node, so everything of the host comes through `src/ports/`; add a port when a tool needs
it. Every edit goes through the editor's commits and history
([`packages/editor/AGENTS.md`](../editor/AGENTS.md)).

- One `apply_edits` call is validated whole and is one undo step. A recipe's lines become ordinary ops of
  the batch (`edits/recipes/`), so names, refusals and undo stay the batch's own.
- A placement refusal or note comes from the editor's own placement, so an agent and a player get the
  same answer. `find_spots` is the source of nodes; never let an agent guess one.
- Everything the agent reads is English and written here; map labels and texts stay in the author's
  languages.
- A tool description holds its purpose, the first call's arguments and one example. The fine print
  belongs in a catalogue concept (`catalogue/tool-concepts.ts`) that a refusal can name. Say a line that
  every answer would repeat once, in the server instructions or per session: the agent pays for each
  word.
- A refusal has a stable `code`, described in `edits/codes.ts`, and a message saying what would work.
- `session/` holds the only state. A write reports itself with `session.wrote`, or the next header calls
  the agent's own edit the player's.
