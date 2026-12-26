import { describe, expect, it } from 'vitest';
import { parseRankedSettings } from '../../src/ranked/settings.js';
import { SETTINGS } from '../support/ranked-fixture.js';

const judge = (settings: object) => parseRankedSettings(Buffer.from(JSON.stringify(settings)));

describe('the settings file', () => {
  it('passes when the relays can read it too', () => {
    expect(judge(SETTINGS)).toEqual({ ok: true, value: SETTINGS });
  });

  it('is refused for a seat, a nation or a speed no relay takes', () => {
    const [first, ...others] = SETTINGS.pool;
    const pool = [{ ...first, pairs: [[0, 99]] }, ...others];
    expect(judge({ ...SETTINGS, pool })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('pairs'),
    });
    expect(judge({ ...SETTINGS, nations: [1, 999] })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('nations'),
    });
    expect(judge({ ...SETTINGS, speeds: [3, 99] })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('speeds'),
    });
  });
});
