import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { relative, sep } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

// Suites from several worktrees run side by side; the forked workers inherit the lowered priority,
// so the desktop and agent CLIs stay responsive. Some hosts refuse the change; run anyway.
try {
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
} catch {}

/** Bounded so several worktrees running suites at once do not oversubscribe one machine. */
const MAX_WORKERS = 4;
/** A hang guard only: a loaded four-core runner stretches a 6 s file past the 5 s default. Hooks that
 *  build a shared scenario get the same guard. */
const TEST_TIMEOUT_MS = 120_000;
/** The limit of `vi.waitFor` and `expect.poll`, whose default second is too short for a loaded machine. A
 *  wait ends as soon as its condition holds, so only a failing one takes this long, and it fails before its
 *  test times out, naming the condition. */
const WAIT_TIMEOUT_MS = 20_000;
const SHARED = {
  isolate: false,
  testTimeout: TEST_TIMEOUT_MS,
  hookTimeout: TEST_TIMEOUT_MS,
  provide: { waitTimeoutMs: WAIT_TIMEOUT_MS },
  expect: { poll: { timeout: WAIT_TIMEOUT_MS } },
};

/** Every project loads these; the first cleans up after the worker's previous file. */
const SETUP_FILES = [
  './packages/app/test/support/clean-worker.ts',
  './packages/app/test/support/long-waits.ts',
];
const APP_SETUP_FILES = [
  ...SETUP_FILES,
  './packages/app/test/support/silence-diag.ts',
  './packages/app/test/support/fixed-locale.ts',
  './packages/app/test/support/dom-shims.ts',
];

const APP_TESTS = 'packages/app/test/**/*.test.ts';
/** The browser packages below the app, whose tests take the app's setup files. */
const BROWSER_PACKAGE_TESTS =
  'packages/{platform,i18n,ui,content,world,client-shell,world-view,editor-ui}/test/**/*.test.ts';

/** Real-content tests: `npm run test:content` selects them, `npm test` filters the project out. */
const CONTENT_TESTS = 'packages/app/test/real-content/**/*.test.ts';

/**
 * The slow tier: scale, long-run and real-time files that `npm run test:slow` and CI run, and
 * `npm test` skips.
 */
const SLOW_APP_TESTS = [
  'packages/app/test/view/unit-controls/orders/army-march.test.ts',
  'packages/app/test/scenes/army/battle.test.ts',
  'packages/app/test/session/snapshot-mirror-scenes.test.ts',
  'packages/app/test/session/worker/worker-session.test.ts',
  'packages/app/test/session/worker/pacing.test.ts',
  'packages/app/test/session/worker/mirror-truth.test.ts',
  'packages/app/test/session/lockstep-parity.test.ts',
  'packages/app/test/net/relay-slow-display.test.ts',
  'packages/content/test/transfer/transfer-caps.test.ts',
  'packages/content/test/transfer/relay-delivery.test.ts',
];
const SLOW_CORE_TESTS = [
  // Bundles the whole simulation first.
  'packages/api/test/ranked/rerun/program.test.ts',
  // Compares the combat filter with the full ladder every tick: a unit wrongly left out just stands there.
  'packages/sim/test/systems/conflict/acting-filter-oracle.test.ts',
  'packages/sim/test/systems/movement/army-geometry.test.ts',
  // Shader output read back in Chromium: the only check of these shaders against the CPU's maths.
  'packages/render/test/gpu/map-objects/decor-clip-parity.test.ts',
  'packages/render/test/gpu/terrain/row-depth-gpu.test.ts',
  'packages/render/test/gpu/terrain/shading.test.ts',
  'packages/net-server/test/host/socket-recovery.test.ts',
  'packages/net-server/test/host/army-socket.test.ts',
  'packages/net-server/test/host/map-requests.test.ts',
  'packages/net-server/test/relay/army-session.test.ts',
  'packages/net-server/test/relay/timing/command-responsiveness.test.ts',
];
// A renamed or deleted file would otherwise drop out of both tiers silently.
for (const file of [...SLOW_APP_TESTS, ...SLOW_CORE_TESTS]) {
  if (!existsSync(new URL(file, import.meta.url)))
    throw new Error(`vitest.config.ts: slow test ${file} is missing`);
}

const DOM_ENVIRONMENT = /^\/\/ @vitest-environment jsdom$/m;

/** Vitest drops this flag when a config names its own sequencer, so {@link EnvironmentSequencer} reads it. */
const SHUFFLES_FILES = process.argv.some((arg) => /^--sequence\.shuffle(\.files)?(=true)?$/.test(arg));

/**
 * Runs the files of one environment together. Vitest keeps a worker, with every module it has loaded,
 * only while the next queued file has the same environment; its own order by duration mixes them and
 * makes most app files load the app anew. `--sequence.shuffle.files --sequence.seed=<n>` shuffles the
 * files within an environment, to show a test that depends on the files before it.
 */
class EnvironmentSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const ordered = SHUFFLES_FILES ? this.shuffled(files) : await super.sort(files);
    const groups = Map.groupBy(ordered, ({ project, moduleId }) =>
      JSON.stringify([project.name, DOM_ENVIRONMENT.test(readFileSync(moduleId, 'utf8'))]),
    );
    return [...groups.values()].flat();
  }

  private shuffled(files: TestSpecification[]): TestSpecification[] {
    const { root, sequence } = this.ctx.config;
    // By the path inside the repository, so that a seed gives the same order in every checkout.
    const rank = new Map(
      files.map((file) => {
        const path = relative(root, file.moduleId).replaceAll(sep, '/');
        return [file, createHash('sha256').update(`${sequence.seed}:${path}`).digest('hex')];
      }),
    );
    return files.toSorted((a, b) => ((rank.get(a) ?? '') < (rank.get(b) ?? '') ? -1 : 1));
  }
}

/**
 * `app` needs a page and a language, `core` neither, each with a `-slow` twin, and `content` is opt-in.
 * No project isolates modules, so a test file must not depend on being the first to import one.
 */
export default defineConfig({
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  ssr: { resolve: { conditions: ['source', 'module', 'node', 'development|production'] } },
  test: {
    maxWorkers: MAX_WORKERS,
    // In the listed order: the first setup file may drop the modules the next ones configure.
    sequence: { sequencer: EnvironmentSequencer, setupFiles: 'list' },
    // Keeps transformed modules in node_modules/.vitest-cache, so a focused rerun skips the
    // ~5 s an app test spends transforming its import graph. Edits to any dependency invalidate.
    fsModuleCache: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          ...SHARED,
          include: [APP_TESTS, BROWSER_PACKAGE_TESTS],
          // Spread the defaults: an explicit `exclude` REPLACES them, which would drop `**/dist/**`.
          exclude: [...configDefaults.exclude, CONTENT_TESTS, ...SLOW_APP_TESTS],
          setupFiles: APP_SETUP_FILES,
        },
      },
      {
        extends: true,
        test: { name: 'app-slow', ...SHARED, include: SLOW_APP_TESTS, setupFiles: APP_SETUP_FILES },
      },
      {
        extends: true,
        test: {
          name: 'core',
          ...SHARED,
          include: ['{packages,tools}/*/test/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'packages/app/**', BROWSER_PACKAGE_TESTS, ...SLOW_CORE_TESTS],
          setupFiles: SETUP_FILES,
        },
      },
      {
        extends: true,
        test: { name: 'core-slow', ...SHARED, include: SLOW_CORE_TESTS, setupFiles: SETUP_FILES },
      },
      {
        extends: true,
        test: {
          name: 'content',
          ...SHARED,
          include: [CONTENT_TESTS],
          setupFiles: APP_SETUP_FILES,
        },
      },
    ],
  },
});
