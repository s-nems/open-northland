import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksFor } from '../../test-modes/changed-tests.mjs';

const FILES = {
  'packages/sim/src/trade/route.ts': '',
  'packages/sim/test/trade/route.test.ts': "import { route } from '../../src/trade/route.js';",
  'packages/sim/test/trade/caravan.test.ts': '',
  'packages/sim/test/army/march.test.ts': '',
  'packages/sim/test/core/hygiene.test.ts': '',
  'packages/app/test/hud/trade.test.ts': "import { route } from '@open-northland/sim/trade/route.js';",
  'packages/app/test/real-content/trade.test.ts':
    "import { route } from '@open-northland/sim/trade/route.js';",
  'packages/app/test-e2e/trade.test.ts': "import { route } from '@open-northland/sim/trade/route.js';",
  'packages/app/test/world-setup-hygiene.test.ts': '',
  'packages/data/test/goods.test.ts': '',
  'packages/map-format/test/document.test.ts': '',
};
const checks = (...changed) => checksFor(changed, Object.keys(FILES), (path) => FILES[path]);

test('a changed module selects its folder, its importers and the contracts of the simulation', () => {
  assert.deepEqual(checks('packages/sim/src/trade/route.ts').tests, [
    'packages/app/test/hud/trade.test.ts',
    'packages/sim/test/core/hygiene.test.ts',
    'packages/sim/test/trade/caravan.test.ts',
    'packages/sim/test/trade/route.test.ts',
  ]);
});

test('a real-content test runs for its own change only', () => {
  assert.deepEqual(checks('packages/sim/src/trade/route.ts').contentTests, []);
  const own = 'packages/app/test/real-content/trade.test.ts';
  assert.deepEqual(checks(own).contentTests, [own]);
});

test('a changed browser test is named, not run', () => {
  const own = 'packages/app/test-e2e/trade.test.ts';
  assert.deepEqual(checks(own).tests, []);
  assert.deepEqual(checks(own).endToEnd, [own]);
});

test('the map format and its tables in data check the format and the maps of the data pack', () => {
  for (const path of ['packages/map-format/src/document.ts', 'packages/data/src/schema/maps/values.ts']) {
    assert.ok(checks(path).tests.includes('packages/map-format/test/document.test.ts'), path);
    assert.equal(checks(path).packMaps, true, path);
  }
  assert.equal(checks('packages/sim/src/trade/route.ts').packMaps, false);
  const fixture = checks('packages/map-format/test/fixtures/current/map.json');
  assert.deepEqual(fixture.tests, ['packages/map-format/test/document.test.ts']);
  assert.equal(fixture.packMaps, false);
});

test('a table of data selects the tests of data, world setup its determinism scan', () => {
  assert.deepEqual(checks('packages/data/src/schema/economy/goods.ts').tests, [
    'packages/data/test/goods.test.ts',
  ]);
  assert.deepEqual(checks('packages/world/src/game/world/build.ts').tests, [
    'packages/app/test/world-setup-hygiene.test.ts',
  ]);
});

test('a changed lockfile or setup file selects everything beside the other checks', () => {
  assert.equal(checks('packages/app/test/support/clean-worker.ts').everything, true);
  const both = checks('package-lock.json', 'scripts/unzip.mjs', 'translations/pol/gui.json');
  assert.deepEqual([both.everything, both.scripts, both.translations], [true, true, true]);
  assert.equal(checks('packages/sim/src/trade/route.ts').everything, false);
});
