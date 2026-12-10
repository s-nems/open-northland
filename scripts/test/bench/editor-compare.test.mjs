import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSummaries, formatComparison } from '../../bench/browser/editor-compare.mjs';

const report = (summary, extra = {}) => ({
  completed: true,
  comparable: true,
  mapId: 'wyspa',
  size: { width: 650, height: 650 },
  viewport: { width: 1920, height: 1080 },
  deviceScale: 1,
  hardware: { renderer: 'gpu' },
  summary,
  ...extra,
});

test('two summaries compare key by key against the noise band', () => {
  const before = report({ 'open.first.idle': 1000, 'typing.p95': 20, 'fill.fill': 500, 'save.install': 0.1 });
  const after = report({
    'open.first.idle': 500,
    'typing.p95': 21,
    'undo.unit-move.undo.median': 9,
    'save.install': 0.2,
  });
  const { rows, bandPct, differs } = compareSummaries(before, after);
  const verdict = (name) => rows.find((row) => row.name === name)?.verdict;
  assert.equal(bandPct, 8);
  assert.deepEqual(differs, []);
  assert.equal(rows.find((row) => row.name === 'open.first.idle')?.ratio, 0.5);
  assert.equal(verdict('open.first.idle'), 'FASTER');
  assert.equal(verdict('typing.p95'), '~');
  assert.equal(verdict('fill.fill'), 'removed');
  assert.equal(verdict('undo.unit-move.undo.median'), 'added');
  assert.equal(verdict('save.install'), 'below-floor');
  assert.match(formatComparison(before, after, compareSummaries(before, after)), /0\.50x {2}FASTER/);
});

test('a profiled side widens the band and another scenario is named', () => {
  const comparison = compareSummaries(
    report({ 'open.first.idle': 1000 }),
    report({ 'open.first.idle': 1150 }, { comparable: false, profiled: ['open'], size: 'source' }),
  );
  assert.equal(comparison.bandPct, 20);
  assert.equal(comparison.rows[0]?.verdict, '~');
  assert.deepEqual(comparison.differs, ['size']);
});
