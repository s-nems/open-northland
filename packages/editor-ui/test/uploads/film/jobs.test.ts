import { describe, expect, it } from 'vitest';
import { createFilmJobs, type FinishedFilm } from '../../../src/uploads/film/jobs.js';
import { fakeFilms, film } from '../../support/texts-stage.js';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const mp4 = (name: string) => new File([new Uint8Array(8)], name, { type: 'video/mp4' });
const LIST = { kind: 'add', place: { kind: 'list' } } as const;

describe('the films a session converts', () => {
  it('keeps a film that finished with no view to hear it for the next view', async () => {
    const films = fakeFilms();
    films.answers.set('intro.mp4', Promise.resolve(film(100)));
    const jobs = createFilmJobs(films.converter);
    const first: FinishedFilm[] = [];
    const stop = jobs.follow({ take: (done) => first.push(done), changed: () => {}, progressed: () => {} });
    jobs.start(mp4('intro.mp4'), LIST);
    // The view goes, as a switch to a sub-map takes it, while the film converts.
    stop();
    await settled();
    expect(first).toEqual([]);
    const next: FinishedFilm[] = [];
    jobs.follow({ take: (done) => next.push(done), changed: () => {}, progressed: () => {} });
    expect(next.map((done) => done.job.name)).toEqual(['intro.mp4']);
    expect(jobs.converting).toEqual([]);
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
