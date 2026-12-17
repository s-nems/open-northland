import { convertFilm, type FilmJob } from './convert.js';
import type { FilmOutcome, FilmRequest, FilmResponse, FilmStep } from './protocol.js';

/** The least change of a step's share that is reported again, so a long encoding posts about a
 *  hundred progress messages. */
const PROGRESS_STEP = 0.01;

export interface FilmWorkerPort {
  postMessage(message: FilmResponse, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<FilmRequest>) => void): void;
}

/** The buffers an outcome's bytes live in, moved to the page with it. */
function transferOf(outcome: FilmOutcome): Transferable[] {
  if (outcome.kind === 'refused') return [];
  const buffers = [outcome.film.bytes.buffer];
  if (outcome.kind === 'converted') buffers.push(outcome.poster.bytes.buffer);
  return buffers.filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}

/** Converts the films `port` asks for in turn, reporting each one's progress, until it is done or
 *  cancelled. */
export function serveFilms(port: FilmWorkerPort, poster: FilmJob['poster']): void {
  const running = new Map<number, AbortController>();
  let turn: Promise<void> = Promise.resolve();
  port.addEventListener('message', ({ data: request }) => {
    if (request.kind === 'cancel') {
      running.get(request.id)?.abort();
      return;
    }
    const { id } = request;
    const controller = new AbortController();
    running.set(id, controller);
    let reported: { step: FilmStep; share: number } | null = null;
    const report = (step: FilmStep, share: number) => {
      if (reported?.step === step && share - reported.share < PROGRESS_STEP && share < 1) return;
      reported = { step, share };
      port.postMessage({ id, kind: 'progress', step, share });
    };
    // One at a time: each holds a decoder, an encoder and the film it writes in memory.
    turn = turn
      .then(() => convertFilm(request.file, { signal: controller.signal, report, poster }))
      .then((outcome) => {
        running.delete(id);
        port.postMessage({ id, kind: 'done', outcome }, transferOf(outcome));
      });
  });
}
