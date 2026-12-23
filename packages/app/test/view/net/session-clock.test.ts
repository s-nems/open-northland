import { describe, expect, it } from 'vitest';
import { speedControlFor } from '../../../src/view/net/session-clock.js';

describe('speedControlFor', () => {
  const at = (requestedSpeed: number, paused = false) => speedControlFor({ requestedSpeed, paused });

  it('stands at the requested preset, whatever speed a governed room runs at', () => {
    expect(at(1)).toEqual({ running: 'normal', paused: false });
    expect(at(2)).toEqual({ running: 'fast', paused: false });
    expect(at(3, true)).toEqual({ running: 'faster', paused: true });
  });
});
