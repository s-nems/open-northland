# Map editor design

This folder describes the map editor built into Open Northland: what it must do, the map format it
saves, its interface, the rule vocabulary, the words it uses, the order of work and the reasons for its
decisions. Implementation follows these documents; read the root `AGENTS.md` first, as for any work
in this repository.

## Reading order

| Order | Document | Answers | Wins on |
| --- | --- | --- | --- |
| 1 | [SPEC.md](SPEC.md) | what is built, for whom, what is in and out of scope | requirements |
| 2 | [PLAN.md](PLAN.md) | what to do next, the work packages, how to work on the branch, checks, previews | order of work and branch practice |
| 3 | [FORMAT.md](FORMAT.md) | every field of the map documents, validation, import, migration; final | the format |
| 4 | [UI.md](UI.md) | the interface specification: layouts, controls, keys, states and wording of each stage | the interface |
| 5 | [RULES.md](RULES.md) | rule sentences, the condition and action catalogue, pickers, recipes, computer plans | rule vocabulary |
| 6 | [GLOSSARY.md](GLOSSARY.md) | every interface word in Polish and English and where it comes from | words |
| 7 | [DECISIONS.md](DECISIONS.md) | why each contested choice was made, with its evidence | nothing; it explains |
| 8 | [mockup/](mockup/README.md) | a clickable illustration of UI.md | nothing; UI.md wins where they differ |
| 9 | `research/` | measurements, engine facts with file references, UX findings | nothing; evidence only |

Read SPEC.md and PLAN.md in full, then the parts of the others your work package names. When two
documents disagree, the one that owns the topic wins, as the last column says; SPEC.md wins any other
disagreement about what the editor must do. Report a contradiction instead of picking a side.

Repository contracts (root `AGENTS.md`, package `AGENTS.md` files, `docs/TESTING.md`) win over all of
these on engineering rules.

## Branch rule

- All editor work lives on `feat/map-editor`. Each package works on its own branch from its tip and
  fast-forwards into it, as PLAN.md "Branch, worktrees, commits" describes.
- `feat/map-editor` reaches `main` once, as a whole, by fast-forward, and only on the owner's explicit
  word.
- Nothing is pushed to any remote unless the owner asks.

## The mockup

A clickable HTML wireframe of the interface, not product code. From the repository root:

```sh
node docs/design/map-editor/mockup/serve.mjs 5231
```

then open <http://127.0.0.1:5231/docs/design/map-editor/mockup/>. [mockup/README.md](mockup/README.md)
lists the entry addresses and what is real or placeholder. Stop the server when done. UI.md, not the
mockup, is the specification where the two differ.

## Current state

- Planning is done: requirements, the format, every stage's interface (UI.md and the mockup), the
  rules and the words are written down. The format is final except where a spike can still change
  it (PLAN.md M0-D1).
- Nothing is implemented yet.
- Start at PLAN.md "Status and dependencies": the day-one packages (the M0 spikes, M1-01, M1-02,
  M2-01, M2-02) run while the owner signs off each stage's design (M0-D2, M4-D, M5-D, M7-D, M9-D).
