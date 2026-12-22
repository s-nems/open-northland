// Which tests belong to a change. The layout rule (AGENTS.md) puts a module's test at the same path
// under its package's `test/`, so the folder of a changed module names its tests; the tests that import
// the module directly come on top. Tests further away are left to the full suite in CI and the nightly run.
import { dirname, join, normalize } from 'node:path/posix';

const TEST_FILE = /\.test\.ts$/;
const SOURCE = /^((?:packages|tools)\/[^/]+)\/src\/(.+)\.tsx?$/;
const CODE = /\.[cm]?[jt]sx?$/;
const REAL_CONTENT = 'packages/app/test/real-content/';
const IMPORT = /(?:from|import|import\()\s*['"]([^'"]+)['"]/g;
const WORKSPACE = /^@open-northland\/([^/]+)\/(.+)$/;

/** Files whose change can break any test: only the whole suite covers them. */
const EVERYTHING = [/^vitest\.config\.ts$/, /^package-lock\.json$/, /^tsconfig[^/]*\.json$/];

/** Tests that guard a contract of a whole package, run for any change to its sources. */
const CONTRACTS = [
  {
    of: /^packages\/(sim|lockstep|map-format)\/src\//,
    tests: [
      'packages/sim/test/core/hygiene.test.ts',
      'packages/sim/test/simulation/fuzz-determinism.test.ts',
      'packages/sim/test/simulation/golden-trace.test.ts',
      'packages/sim/test/save/fixture.test.ts',
    ],
  },
  { of: /^packages\/(map-format|map-import)\/src\//, under: 'packages/map-format/test/' },
];
/** Changes that can make a map the data pack ships in the map format stop passing. */
const MAP_FORMAT = /^packages\/map-format\/src\//;
const DOCS = /\.md$/;
const SCRIPT = /^scripts\/(.+)\.mjs$/;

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
  if (changed.some((path) => EVERYTHING.some((rule) => rule.test(path)))) return { everything: true };
  const tests = files.filter((path) => TEST_FILE.test(path));
  const present = new Set(files);
  const chosen = new Set(changed.filter((path) => TEST_FILE.test(path) && present.has(path)));
  const add = (matches) => {
    for (const path of tests) if (matches(path)) chosen.add(path);
  };

  for (const path of changed) {
    const source = SOURCE.exec(path);
    if (source === null) continue;
    const [, root, module] = source;
    const folder = dirname(module);
    add((test) => test === `${root}/test/${module}.test.ts` || test.startsWith(`${root}/test/${module}/`));
    if (folder !== '.') add((test) => dirname(test) === `${root}/test/${folder}`);
    for (const { of, tests: named, under } of CONTRACTS) {
      if (!of.test(path)) continue;
      add((test) => named?.includes(test) || (under !== undefined && test.startsWith(under)));
    }
  }

  const code = new Set(changed.filter((path) => CODE.test(path) && !TEST_FILE.test(path)));
  if (code.size > 0) {
    add((test) => {
      for (const [, specifier] of read(test).matchAll(IMPORT))
        if (targetsOf(test, specifier).some((target) => code.has(target))) return true;
      return false;
    });
  }

  const scriptTests = new Set();
  for (const path of changed) {
    const script = SCRIPT.exec(path);
    if (script === null) continue;
    const test = script[1].startsWith('test/') ? path : `scripts/test/${script[1]}.test.mjs`;
    if (present.has(test) && test.endsWith('.test.mjs')) scriptTests.add(test);
  }
  const sorted = [...chosen].sort();
  return {
    everything: false,
    tests: sorted.filter((path) => !path.startsWith(REAL_CONTENT)),
    // A real-content test runs for its own change only: the nightly run holds the rest.
    contentTests: sorted.filter((path) => path.startsWith(REAL_CONTENT) && changed.includes(path)),
    scriptTests: [...scriptTests].sort(),
    packMaps: changed.some((path) => MAP_FORMAT.test(path)),
    docs: changed.some((path) => DOCS.test(path)),
    code: changed.some((path) => CODE.test(path) || path.endsWith('.json')),
  };
}
