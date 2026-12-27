# Documentation

Read the root contract first, then only the references needed for the task:

| Task | Start here |
| --- | --- |
| Understand package ownership or runtime flow | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Change simulation state or systems | `packages/sim/AGENTS.md`, then [ECS.md](ECS.md) |
| Change generated content or joins | Package contract, then [DATA-FORMAT.md](DATA-FORMAT.md) |
| Choose checks, write or delete a test | [TESTING.md](TESTING.md) |
| Use a wider suite, playtest, screenshot or benchmark tool | [TEST-TOOLS.md](TEST-TOOLS.md) |
| Run the app, content conversion or diagnostics | Relevant section of [DEVELOPMENT.md](DEVELOPMENT.md) |
| Add or check a translation overlay | [`translations/AGENTS.md`](../translations/AGENTS.md), then [DEVELOPMENT.md](DEVELOPMENT.md#translation-overlays) |
| Select backlog work | The [issues](https://github.com/s-nems/open-northland/issues); `npm run tickets:list` for tickets not yet moved there |
| Work on the map editor | `packages/editor/AGENTS.md`, `packages/editor-ui/AGENTS.md`, then [formats/MAP-FORMAT.md](formats/MAP-FORMAT.md) |
| Work on the editor's agent tools | `packages/editor-agent/AGENTS.md`, then `packages/editor/AGENTS.md` |
| Change the map documents | `packages/map-format/AGENTS.md`, then [formats/MAP-FORMAT.md](formats/MAP-FORMAT.md) |

Package trees, manifests and test files are the source of truth for file locations and executable
behavior. Open deeper format references when the task needs their evidence.

Other references:

- [`API.md`](API.md): the API server: map catalogue, bug reports, accounts and ranked play
- [`BROWSER-DEVELOPMENT.md`](BROWSER-DEVELOPMENT.md): browser entries and screenshots
- [`PERFORMANCE.md`](PERFORMANCE.md): profiling and benchmark commands
- [`BUILDING.md`](BUILDING.md): builds, packaging and images
- [`SCENES.md`](SCENES.md): acceptance scenes for tests and human review
- [`PLAYTESTS.md`](PLAYTESTS.md): which maps a mission playtest has driven to the end, and what it found
- [`NETWORK.md`](NETWORK.md): multiplayer protocol, lockstep and server
- [`GRAPHICS.md`](GRAPHICS.md): first-launch hardware defaults, effect costs and calibration limits
- [`LEGAL.md`](LEGAL.md): game-data, licensing, trademark rules, and acceptable evidence
- [`GLOSSARY.md`](GLOSSARY.md): project and format terms
- [`formats/`](formats/): notes about decoded file formats
- [`formats/CAMPAIGN-FORMAT.md`](formats/CAMPAIGN-FORMAT.md): the campaigns players make of maps
- [`formats/MAP-FORMAT.md`](formats/MAP-FORMAT.md): the map documents the game loads and the editor
  saves; [`formats/MAP-GROUND.md`](formats/MAP-GROUND.md): the ground and transitions the editor bakes

## Work tracker

Open tasks are [GitHub issues](https://github.com/s-nems/open-northland/issues). [`tickets/`](tickets/)
holds older tickets that are being moved there one at a time; a completed one is deleted because Git
already keeps the history. See [`tickets/README.md`](tickets/README.md) for their format.

## Agent instructions

The root [`./AGENTS.md`](../AGENTS.md) is the project-wide contract for coding agents. Package-local
files add rules for their folder.

`CLAUDE.md` only loads the nearest `./AGENTS.md`; Codex reads `./AGENTS.md` directly.

Do not create running history documents or catch-all planning files. Put stable rules in an
`./AGENTS.md`, current work in a ticket, and completed details in Git history.
