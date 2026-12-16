import { describe, expect, it } from 'vitest';
import { createFilmJobs, type FinishedFilm } from '../../../src/uploads/film/jobs.js';
import { fakeFilms, film } from '../../support/texts-stage.js';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const mp4 = (name: string) => new File([new Uint8Array(8)], name, { type: 'video/mp4' });
const LIST = { kind: 'add', place: { kind: 'list' }, aim: null } as const;
const follower = (heard: FinishedFilm[]) => ({
  take: (done: FinishedFilm) => heard.push(done),
  changed: () => {},
  progressed: () => {},
});

describe('the films a session converts', () => {
  it('keeps a film that finished with no view to hear it for the next view, once that view is built', async () => {
    const films = fakeFilms();
    films.answers.set('intro.mp4', Promise.resolve(film(100)));
    const jobs = createFilmJobs(films.converter);
    const first: FinishedFilm[] = [];
    const stop = jobs.follow(follower(first));
    jobs.start(mp4('intro.mp4'), LIST);
    // The view goes, as a switch to a sub-map takes it, while the film converts.
    stop();
    await settled();
    expect(first).toEqual([]);
    const next: FinishedFilm[] = [];
    jobs.follow(follower(next));
    // The next view asks while it is still being built, and hears the film after.
    expect(next).toEqual([]);
    await settled();
    expect(next.map((done) => done.job.name)).toEqual(['intro.mp4']);
    expect(jobs.converting).toEqual([]);
  });

  it('keeps a film that waits for its poster across views, and hears it converted with the picture', async () => {
    const films = fakeFilms();
    films.answers.set('intro.mp4', Promise.resolve(film(100, 'noPoster')));
    const jobs = createFilmJobs(films.converter);
    const stop = jobs.follow(follower([]));
    jobs.start(mp4('intro.mp4'), LIST);
    await settled();
    stop();
    const [wait] = jobs.waiting;
    expect(wait?.name).toBe('intro.mp4');
    const next: FinishedFilm[] = [];
    jobs.follow(follower(next));
    const key = wait?.key ?? -1;
    expect(jobs.posterConverting(key)).toBe(true);
    expect(jobs.posterConverting(key)).toBe(false);
    const poster = {
      kind: 'picture',
      type: 'image/png',
      bytes: new Uint8Array([1]),
      width: 1,
      height: 1,
      source: { width: 1, height: 1 },
    } as const;
    jobs.posterDone(key, poster);
    expect(jobs.waiting).toEqual([]);
    expect(next.map((done) => done.outcome)).toEqual([
      { kind: 'converted', film: expect.anything(), poster },
    ]);
  });

  it('aborts every conversion when the map closes, and hears none of them after', async () => {
    const films = fakeFilms();
    films.answers.set('a.mp4', new Promise(() => {}));
    films.answers.set('b.mp4', new Promise(() => {}));
    const jobs = createFilmJobs(films.converter);
    jobs.start(mp4('a.mp4'), LIST);
    jobs.start(mp4('b.mp4'), LIST);
    jobs.dispose();
    expect(films.cancelled).toEqual(['a.mp4', 'b.mp4']);
    expect(jobs.converting).toEqual([]);
  });
});
