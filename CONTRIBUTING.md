# Contributing to Open Northland

Code, bug reports, platform testing, and documentation fixes are welcome.

## Keep game data out of Git

Open Northland is an independent implementation. Do not include any of the following in a commit,
pull request, or issue attachment:

- files from a *Cultures* installation or the source data pack;
- generated files from `content/`;
- extracted text, audio, screenshots, or temporary decoder dumps;
- copied or translated code from another engine implementation.

Format and behavior work must be based on an owned game copy, readable configuration, byte-level
evidence, published format specifications, or observation of the running game. See
[`docs/LEGAL.md`](docs/LEGAL.md).

## Set up the repository

Use Node.js `>=22.12.0`.

```bash
npm ci
npm run build
npm test
```

The normal development setup does not need game files. `npm run build` and `npm run dev` offer to
download the Open Northland source data pack, which only playable content and asset pipeline tests
need; answer `n` to build without it. Those steps are in [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## Before opening a pull request

Read [`AGENTS.md`](AGENTS.md). It is written for both contributors and coding agents and contains the
rules that protect determinism, content boundaries, and performance.

Run the check of your change once it is finished:

```bash
npm run test:changed
```

It lints, typechecks and runs the tests that belong to the files you changed. CI runs the whole suite on the
pull request. [`docs/TESTING.md`](docs/TESTING.md) lists the few changes that need another look.

Keep these points in mind:

- A golden hash changes only when behavior changes intentionally. Explain the change in the commit.
- Visual and audio work needs human inspection. A passing test cannot approve pixels or sound.
- Keep changes focused and remove dead code you encounter in the part you edit.
- Add player-visible behavior to an acceptance scene when practical.

CI runs formatting, build and test checks on Ubuntu. A Windows test run is available through
manual workflow dispatch; macOS is not a CI gate.

## Commits and tickets

Use a short [Conventional Commit](https://www.conventionalcommits.org/) message with a capitalized,
imperative description and no scope, for example `fix: Clamp path cost at map edge`.

Open work lives in the [issues](https://github.com/s-nems/open-northland/issues). Before starting
one, verify that its observations still match the code, and comment or assign yourself so nobody
duplicates the work. End the commit that finishes it with `Fixes #<number>`.

An issue describes a problem, not a solution: what is wrong or missing, the shortest way to see it,
and what you expected. [`docs/tickets/`](docs/tickets/) holds older tickets that are being moved to
issues; do not add files there.

## License

By contributing, you confirm that the work is yours and license it under AGPL-3.0-or-later.
