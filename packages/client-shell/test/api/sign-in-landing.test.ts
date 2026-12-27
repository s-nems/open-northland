import { afterEach, describe, expect, it } from 'vitest';
import {
  handOver,
  landingAt,
  landingPort,
  otherLanding,
  waitForLandings,
} from '../../src/api/sign-in-landing.js';

describe('the page a sign-in comes back to', () => {
  it('stands first at a port of this machine', () => {
    expect(landingPort('http://127.0.0.1:5173/?menu=multiplayer')).toBe(5173);
    expect(landingPort('http://localhost:5173/index.html')).toBe(5173);
    // The server comes back to the root of the address, where a game under a path is not.
    expect(landingPort('http://127.0.0.1:5173/game/')).toBeNull();
    expect(landingPort('http://127.0.0.1/')).toBeNull();
    expect(landingPort('http://[::1]:5173/')).toBeNull();
    expect(landingPort('https://127.0.0.1:5173/')).toBeNull();
    expect(landingPort('http://127.0.0.1.example.org:5173/')).toBeNull();
    expect(landingPort('http://192.168.1.5:5173/')).toBeNull();
  });

  it('is told from the game by what it brought alone', () => {
    expect(landingAt('http://127.0.0.1:5173/?code=abc&state=s')).toEqual({ code: 'abc', state: 's' });
    expect(landingAt('http://127.0.0.1:5173/?error=signInCancelled&state=s')).toEqual({
      code: null,
      state: 's',
    });
    expect(landingAt('http://127.0.0.1:5173/')).toBeNull();
    expect(landingAt('http://127.0.0.1:5173/?code=abc')).toBeNull();
    expect(landingAt('http://127.0.0.1:5173/?menu=multiplayer&code=abc&state=s')).toBeNull();
    expect(landingAt('https://game.example.org/?code=abc&state=s')).toBeNull();
  });

  it('may wait under the other name of this machine', () => {
    expect(otherLanding('http://127.0.0.1:5173/?code=abc')).toBe('http://localhost:5173/?code=abc');
    expect(otherLanding('http://localhost:5173/?code=abc')).toBeNull();
  });
});

describe('a landing', () => {
  const stops: (() => void)[] = [];
  /** What the page that waits for the sign-in `own` took in. */
  const waiting = (own: string): readonly unknown[] => {
    const taken: unknown[] = [];
    const stop = waitForLandings((landing) => landing.state === own && taken.push(landing) > 0);
    stops.push(stop);
    return taken;
  };
  const stopAll = (): void => {
    for (const stop of stops.splice(0)) stop();
  };
  afterEach(stopAll);

  it('reaches the page that began the sign-in and no other', async () => {
    const [here, there] = [waiting('here'), waiting('there')];
    const landings = [
      { code: 'one', state: 'here' },
      { code: null, state: 'here' },
      { code: 'two', state: 'there' },
    ];
    for (const landing of landings) await expect(handOver(landing)).resolves.toBe(true);
    expect(here).toEqual(landings.slice(0, 2));
    expect(there).toEqual(landings.slice(2));
  });

  it('is told that nobody waits, only another page does, or none any more', async () => {
    const landing = { code: 'one', state: 'here' };
    await expect(handOver(landing, 20)).resolves.toBe(false);
    waiting('there');
    await expect(handOver(landing, 20)).resolves.toBe(false);
    waiting('here');
    stopAll();
    await expect(handOver(landing, 20)).resolves.toBe(false);
  });
});
