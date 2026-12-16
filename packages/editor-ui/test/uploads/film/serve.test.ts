import { describe, expect, it } from 'vitest';
import { webmFilm } from '../../../../formats/test/fixtures/webm.js';
import type { FilmRequest, FilmResponse } from '../../../src/uploads/film/protocol.js';
import { type FilmWorkerPort, serveFilms } from '../../../src/uploads/film/serve.js';

/** A worker port whose requests the test sends and whose answers it collects. */
function port() {
  const listeners: ((event: MessageEvent<FilmRequest>) => void)[] = [];
  const answers: { message: FilmResponse; transfer: Transferable[] }[] = [];
  const fake: FilmWorkerPort = {
    postMessage: (message, transfer = []) => answers.push({ message, transfer }),
    addEventListener: (_type, listener) => listeners.push(listener),
  };
  const send = (request: FilmRequest) => {
    for (const listener of listeners) listener(new MessageEvent('message', { data: request }));
  };
  const done = (id: number) =>
    expect
      .poll(() => answers.find(({ message }) => message.id === id && message.kind === 'done'))
      .toBeTruthy();
  return { fake, send, answers, done };
}

describe('serving films to the page', () => {
  it('answers a film with its bytes moved to the page, and a cancelled one as cancelled', async () => {
    const { fake, send, answers, done } = port();
    serveFilms(fake, () => Promise.resolve(null));
    const file = new Blob([webmFilm()]);
    send({ id: 1, kind: 'convert', file });
    send({ id: 2, kind: 'convert', file });
    send({ id: 2, kind: 'cancel' });
    await done(1);
    await done(2);
    const kept = answers.find(({ message }) => message.id === 1 && message.kind === 'done');
    expect(kept?.message).toMatchObject({ outcome: { kind: 'noPoster', film: { kept: true } } });
    expect(kept?.transfer).toHaveLength(1);
    const cancelled = answers.find(({ message }) => message.id === 2 && message.kind === 'done');
    expect(cancelled?.message).toEqual({
      id: 2,
      kind: 'done',
      outcome: { kind: 'refused', refusal: { kind: 'cancelled' } },
    });
  });
});
