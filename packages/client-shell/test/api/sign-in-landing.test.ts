import { afterEach, describe, expect, it } from 'vitest';
import {
  handOver,
  type Landings,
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
    expect(landingAt('http://127.0.0.1:5173/?code=abc')).toEqual({ code: 'abc' });
    expect(landingAt('http://127.0.0.1:5173/?error=signInCancelled')).toEqual({ code: null });
    expect(landingAt('http://127.0.0.1:5173/')).toBeNull();
    expect(landingAt('http://127.0.0.1:5173/?menu=multiplayer&code=abc')).toBeNull();
    expect(landingAt('https://game.example.org/?code=abc')).toBeNull();
  });

  it('may wait under the other name of this machine', () => {
    expect(otherLanding('http://127.0.0.1:5173/?code=abc')).toBe('http://localhost:5173/?code=abc');
    expect(otherLanding('http://localhost:5173/?code=abc')).toBeNull();
  });
});

describe('a landing', () => {
  const open: Landings[] = [];
  const waiting = (): Landings => {
    const landings = waitForLandings();
    open.push(landings);
    return landings;
  };
  afterEach(() => {
    for (const landings of open.splice(0)) landings.close();
  });

  it('reaches every page that waits, also one that is busy with the one before', async () => {
    const [here, there] = [waiting(), waiting()];
    const first = here.next();
    await expect(handOver({ code: 'one' })).resolves.toBe(true);
    await expect(handOver({ code: null })).resolves.toBe(true);
    await expect(first).resolves.toEqual({ code: 'one' });
    await expect(here.next()).resolves.toEqual({ code: null });
    await expect(there.next()).resolves.toEqual({ code: 'one' });
  });

  it('is told that nobody waits, or not any more', async () => {
    await expect(handOver({ code: 'one' }, 20)).resolves.toBe(false);
    const landings = waiting();
    const next = landings.next();
    landings.close();
    await expect(next).resolves.toBeNull();
    await expect(landings.next()).resolves.toBeNull();
    await expect(handOver({ code: 'one' }, 20)).resolves.toBe(false);
  });
});
