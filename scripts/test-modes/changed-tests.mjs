// Which tests belong to a change. The layout rule (AGENTS.md) puts a module's test at the same path
// under its package's `test/`, so the folder of a changed module names its tests; the tests that import
// the module directly come on top. Tests further away are left to the full suite in CI and the nightly run.
import { dirname, join, normalize } from 'node:path/posix';

const TEST_FILE = /\.test\.ts$/;
const SOURCE = /^((?:packages|tools)\/[^/]+)\/src\/(.+)\.tsx?$/;
const CODE = /\.[cm]?[jt]sx?$/;
const REAL_CONTENT = 'packages/app/test/real-content/';
/** Browser and Electron tests, which need a build and a runner of their own. */
const END_TO_END = /\/test-e2e\//;
const IMPORT = /(?:from|import|import\()\s*['"]([^'"]+)['"]/g;
const WORKSPACE = /^@open-northland\/([^/]+)\/(.+)$/;

/** Files whose change can break any test: only the whole suite covers them. */
const EVERYTHING = [
  /^vitest\.config\.ts$/,
  /^package-lock\.json$/,
  /^tsconfig[^/]*\.json$/,
  // The setup files the tests run through.
  /^packages\/app\/test\/support\/(clean-worker|dom-shims|fixed-locale|long-waits|silence-diag)\.ts$/,
];
/** What decides whether a map in the map format passes: the format and the tables of `data` it is checked by. */
const MAP_FORMAT =
  /^packages\/(map-format\/(src|test\/fixtures)|data\/src\/(schema\/maps|map-folder|missions|script-lines))\//;

/** Tests that guard a contract of a whole package, run for any change to what they cover. */
const CONTRACTS = [
  {
    of: /^packages\/((sim|lockstep|map-format)\/src|sim\/test\/fixtures|data\/src\/ground-lattice)/,
    tests: [
      'packages/sim/test/core/hygiene.test.ts',
      'packages/sim/test/simulation/fuzz-determinism.test.ts',
      'packages/sim/test/simulation/golden-trace.test.ts',
      'packages/sim/test/save/fixture.test.ts',
    ],
  },
  {
    // Everything that writes a world before its first tick, scanned file by file.
    of: /^packages\/(app\/src\/scenes|content\/src\/(catalog|gui|map)|world\/src\/(game|session))\//,
    tests: ['packages/app/test/world-setup-hygiene.test.ts'],
  },
  { of: MAP_FORMAT, under: 'packages/map-format/test/' },
  { of: /^packages\/map-import\/src\//, under: 'packages/map-format/test/' },
  { of: /^packages\/editor\/test\/fixtures\//, under: 'packages/editor/test/' },
  // Its tests stand flat and import the package's index, so no path leads from a table to its test.
  { of: /^packages\/data\/src\//, under: 'packages/data/test/' },
];

/** The repository files an import in `file` may name, or none for a package's bare entry. */
function targetsOf(file, specifier) {
  const named = WORKSPACE.exec(specifier);
  const base = named
    ? `packages/${named[1]}/src/${named[2]}`
    : specifier.startsWith('.')
      ? normalize(join(dirname(file), specifier))
      : null;
  if (base === null) return [];
  const stem = base.replace(/\.js$/, '');
  return [base, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`];
}

/**
 * The checks of `changed` (repository paths, deleted ones included). `files` lists the repository's
 * files and `read` returns one's text.
 */
export function checksFor(changed, files, read) {
  const tests = files.filter((path) => TEST_FILE.test(path) && !END_TO_END.test(path));
  const present = new Set(files);
  const chosen = new Set(tests.filter((path) => changed.includes(path)));
  const add = (matches) => {
    for (const path of tests) if (matches(path)) chosen.add(path);
  };

  for (const path of changed) {
    for (const { of, tests: named, under } of CONTRACTS) {
      if (!of.test(path)) continue;
      add((test) => named?.includes(test) || (under !== undefined && test.startsWith(under)));
    }
    const source = SOURCE.exec(path);
    if (source === null) continue;
    const [, root, module] = source;
    const folder = dirname(module);
    add((test) => test === `${root}/test/${module}.test.ts` || test.startsWith(`${root}/test/${module}/`));
    if (folder !== '.') add((test) => dirname(test) === `${root}/test/${folder}`);
  }

  const code = new Set(changed.filter((path) => CODE.test(path) && !TEST_FILE.test(path)));
  if (code.size > 0) {
    add((test) => {
      for (const [, specifier] of read(test).matchAll(IMPORT))
        if (targetsOf(test, specifier).some((target) => code.has(target))) return true;
      return false;
    });
  }

  const sorted = [...chosen].sort();
  return {
    /** Only the whole suite covers the change; the other checks still name what it leaves out. */
    everything: changed.some((path) => EVERYTHING.some((rule) => rule.test(path))),
    tests: sorted.filter((path) => !path.startsWith(REAL_CONTENT)),
    // A real-content test runs for its own change only: the nightly run holds the rest.
    contentTests: sorted.filter((path) => path.startsWith(REAL_CONTENT) && changed.includes(path)),
    endToEnd: changed.filter((path) => END_TO_END.test(path) && TEST_FILE.test(path) && present.has(path)),
    scripts: changed.some((path) => path.startsWith('scripts/')),
    translations: changed.some((path) => path.startsWith('translations/')),
    packMaps: changed.some((path) => MAP_FORMAT.test(path) && path.includes('/src/')),
    code: changed.some((path) => CODE.test(path) || path.endsWith('.json')),
  };
}
