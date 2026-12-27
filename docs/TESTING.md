# Testing

## While working

Run the test files of what you are changing, nothing wider:

```bash
npx vitest run --project='!content' packages/sim/test/systems/trade/route.test.ts
npx vitest run --project='!content' packages/app/test/hud/chat -t 'test name'
```

Focused runs do not typecheck. After changing types that tests use, run `npm run typecheck` (seconds).

## Finishing a change

```bash
npm run test:changed
```

Run it once, on the finished change. It lints, typechecks, checks docs links and tracked files, and runs
the tests that belong to the files changed since the branch left `main`: those at the same path under
`test/`, those that import a changed module, and the determinism and format contracts when the simulation or
the map format changed. `-- --list` shows the selection; slow and browser tests it leaves out are named at the
end. When it passes, the change is checked:

- Do not add `npm test` or a suite from the table below. CI, the nightly run and the release check own
  them, and a defect only they can see is fixed forward the next day.
- `main` moved: rebase. Run it again only when the rebase had conflicts or the new commits touch the same
  files.
- A fix after review: rerun the tests of what the fix touched.
- A test fails that your change cannot reach: run its file alone. If it passes, name it as flaky in the
  report and go on.

Some changes need one more look, and only at the part that changed:

| Change | Also |
| --- | --- |
| Something the player sees or hears | Do it once in the running game |
| Map or source conversion | `npm run map:convert -- <map id>` on one affected map |
| Desktop shell, windows, files on disk | The matching file of `packages/desktop/test-e2e` |
| Browser storage, the menu's gate, the editor journey | The matching file of `packages/app/test-e2e` |
| The web image (`deploy/web`) | `npm run web:image`, then `node deploy/web/smoke-image.mjs` |

A change to the map format, or to the tables of `packages/data` it is checked by, checks the maps the data pack ships in that format
(`npm run check:pack-maps`, seconds). Original maps are converted again by every content build; the nightly
run sweeps all of them and lists the ones that broke. An added optional field or line kind cannot break
an existing map, so it needs no sweep.

## Suites

| Command | Holds | Runs |
| --- | --- | --- |
| `npm test` | script tests, typecheck, the `app` and `core` projects | CI, nightly |
| `npm run test:slow` | scale, long-run and real-time files listed in `vitest.config.ts` | CI, nightly |
| `npm run test:content` | `packages/app/test/real-content` over the generated content | inside `test:pipeline` |
| `npm run test:pipeline` | a full conversion of the data pack, then `test:content` over it | nightly, release |
| `npm run test:gate` | `packages/app/test-e2e` in headless Chromium | nightly, release |
| `npm run test:desktop` | `packages/desktop/test-e2e` in Electron | nightly, release |
| `npm run test:engines`, `test:boot`, `test:shaders` | other engines, the production build, every shader | release |

`npm run test:nightly` runs the nightly ones in order and writes a summary.
[TEST-TOOLS.md](TEST-TOOLS.md) describes each suite, playtests, screenshots and benchmarks.

## Writing a test

The suite is a budget: every test costs a run on each change and a rewrite on each refactor. Add one for
the behavior you changed or the bug you fixed, in the file that already covers the feature, and delete the
ones your change made redundant.

- The file sits at its subject's path under the package's `test/`; `test:changed` relies on it.
- One test per observable rule, titled with the rule. Inputs that take the same path are one test.
- It must fail when the rule breaks and survive a refactor that keeps the behavior. Write the expected
  value by hand or from source data, never by running the code under test.
- Use the cheapest layer that proves it, under a second, with the fewest ticks and the smallest world.
  Real time, thousand-unit scale and real maps go to the slow or real-content tier.
- No project isolates modules, so files in a worker share one module registry: restore what a test patches
  without `vi`, and do not depend on being first to import a module. `vi.mock` cannot re-apply to a loaded
  module; use `vi.resetModules()` and a dynamic import. To look for a test that depends on the files before
  it, add `--sequence.shuffle.files --sequence.seed=<n>` to a run.
- Parts of a page jsdom lacks go to `packages/app/test/support/dom-shims.ts`, not into one test.
- Wait on a condition or fake timers, never on a delay. `vi.waitFor` and tests have generous limits in
  `vitest.config.ts`; do not set shorter ones.

Do not write a test that:

- restates a constant, type, catalogue row, label, class or layout;
- counts calls, checks a cache hit or object identity, or pins a system's position in the schedule;
- pins a tuned number a balance pass will move: assert the relation instead;
- checks a fixture, a test helper or a bench;
- repeats at another layer, or over real content, what a kept test already proves;
- compares large buffers with `toEqual` (use `Buffer.equals`).

Delete such a test when you meet it, and say in the commit what it guarded.

## Scenario harness

```ts
const result = scenario(content)
  .command({ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 4, y: 6, owner: 0 })
  .run(20)
  .expect('building was placed', (sim) => hasExpectedBuilding(sim));
result.assertOk();
```

Use the public command path when the test is about player input; set components up directly otherwise.
Registered acceptance scenes share one setup between a headless test and the browser ([SCENES.md](SCENES.md)).

## Determinism and goldens

Same seed and input give the same state hash. The hygiene scan rejects nondeterministic globals, the fuzz
suite compares runs and round-trips a save at every checkpoint, and the goldens pin a trace and a save.

A golden is a tripwire. One that moves during a refactor means the behavior changed. When the change is
intended, find the smaller difference that explains it, update the golden in the same commit and name the
behavior there. `UPDATE_SAVE_FIXTURE=1 npx vitest run packages/sim/test/save/fixture.test.ts` rewrites the
save fixture; a save layout change also bumps `SAVE_FORMAT_VERSION`.

## Other platforms

CI runs Ubuntu; the release check adds Windows. Build expected paths with `node:path` instead of `/`
literals, do not rename or delete a file another handle holds, stage beside the tree a rename replaces, and
start `npm` and `npx` through a shell on Windows. Skip a platform test with an explicit condition and
reason, never with a silent return.
