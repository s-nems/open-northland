import { describe, expect, it } from 'vitest';
import { Position, Resource } from '../../src/components/index.js';
import type { Entity } from '../../src/ecs/component.js';
import { TOUCHED_LOG_OVERFLOW_LIMIT, TouchedLog } from '../../src/ecs/touched-log.js';

describe('touched log component collection', () => {
  it('discards overflowed details and resumes collection after the rebuilding drain', () => {
    const log = new TouchedLog();
    log.trackComponents();
    for (let i = 1; i <= TOUCHED_LOG_OVERFLOW_LIMIT; i++) log.record(i as Entity, Position);
    log.record((TOUCHED_LOG_OVERFLOW_LIMIT + 1) as Entity, Resource);
    expect(log.pending(1 as Entity)).toBe(true);
    expect(
      log.drain((_entity, written, count) => {
        expect(written.slice(0, count)).toEqual([Resource]);
      }),
    ).toBe(true);
    log.record(1 as Entity, Position);
    expect(
      log.drain((_entity, written, count) => {
        expect(written.slice(0, count)).toEqual([Position]);
      }),
    ).toBe(false);
  });
});
