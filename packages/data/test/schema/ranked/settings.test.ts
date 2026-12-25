import { expect, it } from 'vitest';
import { validateRankedSettings } from '../../../src/index.js';

const map = (name: string) => ({ map: name, pairs: [[0, 1]] });
const VALID = {
  accepting: true,
  closesAt: null,
  vetoes: 2,
  vetoSeconds: 30,
  peaceMinutes: 60,
  speeds: [3, 2],
  nations: [1, 2],
  pool: ['a', 'b', 'c', 'd', 'e'].map(map),
  notices: ['ended'],
};

it('takes a pool that survives every veto, and a map with a peace of its own', () => {
  const pool = [...VALID.pool.slice(1), { ...map('a'), peaceMinutes: 90 }];
  expect(validateRankedSettings({ ...VALID, pool, closesAt: '2030-02-01T18:00+01:00' })).toMatchObject({
    ok: true,
  });
});

it('refuses settings a match could not be played under, and says where', () => {
  const reasons = [
    [{ pool: VALID.pool.slice(1) }, /^vetoes: .*every map/],
    [{ pool: [...VALID.pool, map('a')] }, /^pool: .*named twice/],
    [{ pool: [...VALID.pool, { map: 'f', pairs: [[1, 1]] }] }, /^pool: .*one seat twice/],
    [{ pool: [...VALID.pool, { ...map('f'), peaceMinute: 90 }] }, /peaceMinute/],
    [{ nations: [] }, /^nations/],
    [{ nations: [1, 1] }, /^nations: .*named twice/],
    [{ peaceMinutes: 61 }, /^peaceMinutes/],
    [{ speeds: [] }, /^speeds/],
    [{ speeds: [3, 2, 3] }, /^speeds: .*named twice/],
    [{ closesAt: '2030-02-01T18:00' }, /^closesAt: .*offset/],
    [{ vetos: 2 }, /vetos/],
  ] as const;
  for (const [change, reason] of reasons) {
    const result = validateRankedSettings({ ...VALID, ...change });
    expect(result.ok ? 'accepted' : result.reason).toMatch(reason);
  }
});
