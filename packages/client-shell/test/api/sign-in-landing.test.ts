import { afterEach, describe, expect, it } from 'vitest';
import {
  handOver,
  type Landings,
  landingAt,
  landingPort,
  landingState,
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

  it('is known by the state the service was given', () => {
    expect(landingState('https://service.example/authorize?client_id=c&state=s')).toBe('s');
  });

  it('may wait under the other name of this machine', () => {
    expect(otherLanding('http://127.0.0.1:5173/?code=abc')).toBe('http://localhost:5173/?code=abc');
    expect(otherLanding('http://localhost:5173/?code=abc')).toBeNull();
  });
});

describe('a landing', () => {
  const open: Landings[] = [];
  const waiting = (state: string): Landings => {
    const landings = waitForLandings(state);
    open.push(landings);
    return landings;
  };
  afterEach(() => {
    for (const landings of open.splice(0)) landings.close();
  });

  it('reaches the page that began the sign-in, also one that is busy with the one before', async () => {
    const [here, there] = [waiting('here'), waiting('there')];
    const first = here.next();
    await expect(handOver({ code: 'one', state: 'here' })).resolves.toBe(true);
    await expect(handOver({ code: null, state: 'here' })).resolves.toBe(true);
    await expect(handOver({ code: 'two', state: 'there' })).resolves.toBe(true);
    await expect(first).resolves.toEqual({ code: 'one', state: 'here' });
    await expect(here.next()).resolves.toEqual({ code: null, state: 'here' });
    await expect(there.next()).resolves.toEqual({ code: 'two', state: 'there' });
  });

  it('is not taken by a page that waits for another', async () => {
    waiting('here');
    await expect(handOver({ code: 'one', state: 'there' }, 20)).resolves.toBe(false);
  });

  it('is told that nobody waits, or not any more', async () => {
    const landing = { code: 'one', state: 'here' };
    await expect(handOver(landing, 20)).resolves.toBe(false);
    const landings = waiting('here');
    const next = landings.next();
    landings.close();
    await expect(next).resolves.toBeNull();
    await expect(landings.next()).resolves.toBeNull();
    await expect(handOver(landing, 20)).resolves.toBe(false);
  });
});
