import { describe, expect, it } from 'vitest';
import { createMember } from '../../../src/relay/member.js';
import { InputDelayEstimator } from '../../../src/relay/timing/input-delay.js';
import { automaticBufferTicks, Responsiveness } from '../../../src/relay/timing/responsiveness.js';
import { startedRoom, TOKEN_B } from '../../support/message-stage.js';

function measured(roundTripMs: number, jitterMs = 0) {
  return {
    ...createMember('member-0123456789', 'A', 0, { delayTicks: 2, roundTripMs, jitterMs, measured: true }),
    seat: 0,
    loaded: true,
  };
}

describe('room responsiveness policy', () => {
  it('keeps stable high latency responsive and reserves more for a lower but erratic round trip', () => {
    expect(automaticBufferTicks([measured(300)], 1)).toBe(1);
    expect(automaticBufferTicks([measured(100, 70)], 1)).toBe(2);
    expect(automaticBufferTicks([measured(40, 2), measured(100, 70)], 1)).toBe(2);
  });

  it('uses the effective tick duration and bounds the reserve', () => {
    const members = [measured(120, 20)];
    expect(automaticBufferTicks(members, 1)).toBe(1);
    expect(automaticBufferTicks(members, 4)).toBe(3);
    expect(automaticBufferTicks(members, 8)).toBe(5);
    expect(automaticBufferTicks([measured(5000, 2000)], 8)).toBe(6);
  });

  it('keeps two ticks for an unmeasured player and excludes spectators and worlds being recovered', () => {
    const stable = measured(120);
    const bad = measured(500, 300);
    expect(automaticBufferTicks([{ ...stable, linkMeasured: false }], 1)).toBe(2);
    for (const inactive of [
      { ...bad, seat: null },
      { ...bad, connected: false },
      { ...bad, loaded: false },
    ]) {
      expect(automaticBufferTicks([stable, inactive], 1)).toBe(1);
    }
    const recovering = {
      ...bad,
      outOfSync: { kind: 'desync' as const, tick: 1, domains: [], reference: 'B' },
    };
    expect(automaticBufferTicks([stable, recovering], 1)).toBe(1);
  });

  it('moves one tick per second of a higher target and per ten seconds of a lower one', () => {
    const policy = new Responsiveness();
    const calm = [measured(120)];
    expect(policy.message()).toMatchObject({ mode: 'auto', bufferTicks: 2, by: null });
    expect(policy.observe(calm, 1, 0)).toBe(false);
    expect(policy.observe(calm, 1, 9999)).toBe(false);
    expect(policy.observe(calm, 1, 10000)).toBe(true);
    expect(policy.message().bufferTicks).toBe(1);
    const erratic = [measured(100, 100)];
    expect(policy.observe(erratic, 1, 10001)).toBe(false);
    expect(policy.observe(erratic, 1, 11000)).toBe(false);
    expect(policy.observe(erratic, 1, 11001)).toBe(true);
    expect(policy.message().bufferTicks).toBe(2);
    expect(policy.observe(erratic, 1, 12000)).toBe(false);
    expect(policy.observe(erratic, 1, 12001)).toBe(true);
    expect(policy.message().bufferTicks).toBe(3);
    policy.observe(calm, 1, 13000);
    expect(policy.observe(calm, 1, 23000)).toBe(true);
    expect(policy.message().bufferTicks).toBe(2);
    policy.observe(calm, 1, 23001);
    expect(policy.observe(calm, 1, 33000)).toBe(false);
    expect(policy.observe(calm, 1, 33001)).toBe(true);
  });

  it.each([
    { base: 120, late: 3000 },
    { base: 300, late: 3000 },
  ])(
    'moves one tick for a single $late ms pong on a $base ms link and returns within the calm window',
    ({ base, late }) => {
      const SAMPLE_MS = 1000;
      const STEADY_SAMPLES = 60;
      const RECOVERY_LIMIT_MS = 40_000;
      const OBSERVATIONS_PER_SAMPLE = 10;
      const link = new InputDelayEstimator();
      const policy = new Responsiveness();
      let now = 0;
      const second = () => {
        for (let i = 0; i < OBSERVATIONS_PER_SAMPLE; i++) {
          now += SAMPLE_MS / OBSERVATIONS_PER_SAMPLE;
          policy.observe([measured(link.roundTripMs, link.jitterMs)], 1, now);
        }
      };
      for (let i = 0; i < STEADY_SAMPLES; i++) {
        link.sample(base);
        second();
      }
      const steady = policy.message().bufferTicks;
      link.sample(late);
      const lateAt = now;
      let peak = steady;
      let settledAt = now;
      while (now - lateAt < RECOVERY_LIMIT_MS) {
        second();
        link.sample(base);
        const ticks = policy.message().bufferTicks;
        peak = Math.max(peak, ticks);
        if (ticks > steady) settledAt = now;
      }
      expect(peak).toBeLessThanOrEqual(steady + 1);
      expect(policy.message().bufferTicks).toBe(steady);
      expect(settledAt - lateAt).toBeLessThan(RECOVERY_LIMIT_MS / 2);
    },
  );

  it('does not count paused or held time as evidence for a smaller buffer', () => {
    const policy = new Responsiveness();
    const members = [measured(40)];
    policy.observe(members, 1, 0);
    policy.observe(members, null, 9000);
    expect(policy.observe(members, 1, 90000)).toBe(false);
    expect(policy.observe(members, 1, 99999)).toBe(false);
    expect(policy.observe(members, 1, 100000)).toBe(true);
  });

  it('keeps manual selections fixed and restarts Auto from its safe reserve', () => {
    const policy = new Responsiveness();
    for (const [mode, bufferTicks] of [
      ['responsive', 1],
      ['balanced', 2],
      ['smooth', 3],
    ] as const) {
      expect(policy.select(mode, 'B')).toBe(true);
      expect(policy.observe([measured(500, 200)], 8, 100000)).toBe(false);
      expect(policy.message()).toMatchObject({ mode, bufferTicks, by: 'B' });
      expect(policy.select(mode, 'A')).toBe(false);
    }
    expect(policy.select('auto', 'A')).toBe(true);
    expect(policy.message()).toMatchObject({ mode: 'auto', bufferTicks: 2, by: 'A' });
  });
});

describe('shared responsiveness selection', () => {
  it('accepts another player, broadcasts once, and preserves the selection across reconnect', () => {
    const s = startedRoom();
    s.b.send({ kind: 'responsiveness', mode: 'smooth' });
    const selected = { kind: 'responsiveness', mode: 'smooth', bufferTicks: 3, by: 'Bartek' };
    expect(s.a.last('responsiveness')).toEqual(selected);
    expect(s.b.last('responsiveness')).toEqual(selected);
    const count = s.a.of('responsiveness').length;
    s.a.send({ kind: 'responsiveness', mode: 'smooth' });
    expect(s.a.of('responsiveness')).toHaveLength(count);
    const back = s.introduce(TOKEN_B, 'Bartek');
    expect(back.last('responsiveness')).toEqual(selected);
    back.send({ kind: 'responsiveness', mode: 'responsive' });
    expect(s.a.last('responsiveness')).toMatchObject({ mode: 'responsive', bufferTicks: 1 });
    expect(back.of('rejected')).toEqual([]);
  });
});
