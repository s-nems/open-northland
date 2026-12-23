import type { SimEvent } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createFilmGate, type MissionFilmEvent } from '../../src/film/gate.js';

const film = (place: number): MissionFilmEvent => ({ kind: 'missionFilm', film: place, seat: null });
const EXIT: SimEvent = { kind: 'missionExit', mission: 1 };
const TRAVEL: SimEvent = {
  kind: 'missionSubMission',
  transition: { kind: 'start', campaignId: 0, mapId: 2, mission: 1 },
};
const LANDSCAPE: SimEvent = { kind: 'missionLandscapeChanged' };

/** A gate whose films end when the test says, logging every step in order. */
function gated() {
  const log: string[] = [];
  const endings: (() => void)[] = [];
  const failures: ((error: Error) => void)[] = [];
  const life = new AbortController();
  const gate = createFilmGate({
    play: (event) => {
      log.push(`play ${event.film}`);
      return new Promise((resolve, reject) => {
        endings.push(() => resolve('ended'));
        failures.push(reject);
      });
    },
    hold: () => log.push('hold'),
    release: () => log.push('release'),
    signal: life.signal,
  });
  const proceed = (events: readonly SimEvent[]): void => {
    log.push(`go ${events.map((event) => event.kind).join(',')}`);
  };
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const endFilm = async (): Promise<void> => {
    endings.shift()?.();
    failures.shift();
    await settled();
  };
  const failFilm = async (): Promise<void> => {
    endings.shift();
    failures.shift()?.(new Error('decoder gone'));
    await settled();
  };
  return { gate, log, proceed, endFilm, failFilm, settled, life };
}

describe('the film gate', () => {
  it('lets an exit of the film`s pass go on only once the film ended, raised before it or after', async () => {
    for (const batch of [
      [LANDSCAPE, film(0), EXIT],
      [EXIT, film(0)],
    ]) {
      const t = gated();
      const frame = [...batch];
      t.gate.events(frame, t.proceed);
      // The frame loop fills its one list anew each frame.
      frame.length = 0;
      await t.settled();
      expect(t.log).toEqual(['hold', 'play 0']);
      expect(t.gate.holding()).toBe(true);
      await t.endFilm();
      // The clock runs again before the exit acts, as it would without the film.
      expect(t.log.slice(2)).toEqual(['release', `go ${batch.map((event) => event.kind).join(',')}`]);
      expect(t.gate.holding()).toBe(false);
    }
  });

  it('holds later batches too: a travel raised after the film waits for its end, in order', async () => {
    const t = gated();
    t.gate.events([film(0)], t.proceed);
    t.gate.events([LANDSCAPE], t.proceed);
    t.gate.events([TRAVEL], t.proceed);
    await t.settled();
    expect(t.log).toEqual(['hold', 'play 0']);
    await t.endFilm();
    expect(t.log.slice(2)).toEqual([
      'release',
      'go missionFilm',
      'go missionLandscapeChanged',
      'go missionSubMission',
    ]);
  });

  it('plays two films one after the other before anything of their batch goes on', async () => {
    const t = gated();
    t.gate.events([film(0), LANDSCAPE, film(1), EXIT], t.proceed);
    let opened = false;
    void t.gate.opened().then(() => {
      opened = true;
    });
    await t.settled();
    await t.endFilm();
    expect(t.log).toEqual(['hold', 'play 0', 'play 1']);
    expect(opened).toBe(false);
    await t.endFilm();
    expect(t.log.slice(3)).toEqual([
      'release',
      'go missionFilm,missionLandscapeChanged,missionFilm,missionExit',
    ]);
    expect(opened).toBe(true);
  });

  it('opens again after a film that failed, as after one that ended', async () => {
    const t = gated();
    t.gate.events([film(0), EXIT], t.proceed);
    await t.settled();
    await t.failFilm();
    expect(t.log).toEqual(['hold', 'play 0', 'release', 'go missionFilm,missionExit']);
    expect(t.gate.holding()).toBe(false);
  });

  it('lets nothing it held go on once the world ended under the film', async () => {
    const t = gated();
    t.gate.events([film(0), EXIT], t.proceed);
    await t.settled();
    const opened = t.gate.opened();
    t.life.abort();
    await t.endFilm();
    await opened;
    expect(t.log).toEqual(['hold', 'play 0']);
  });
});
