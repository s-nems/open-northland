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
  'packages/map-format/src/document.ts': '',
  'packages/map-format/test/document.test.ts': '',
  'scripts/test/report.test.mjs': '',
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

test('only a map format change checks the maps of the data pack', () => {
  assert.equal(checks('packages/map-format/src/document.ts').packMaps, true);
  assert.equal(checks('packages/sim/src/trade/route.ts').packMaps, false);
});

test('a changed script selects its test and a changed lockfile everything', () => {
  assert.deepEqual(checks('scripts/report.mjs').scriptTests, ['scripts/test/report.test.mjs']);
  assert.equal(checks('package-lock.json').everything, true);
});
