import type { IncomingMessage } from 'node:http';
import type { Readable } from 'node:stream';

/** How long a refused body may keep arriving before the connection closes. */
const LINGER_MS = 2000;

/** The client went away before the body ended. */
export class AbortedError extends Error {}

/** The body passed its limit; the rest of it is unread. */
export class BodyTooLargeError extends Error {}

/**
 * Collects `stream` up to `maxBytes`. Past the limit it stops reading and fails at once, without
 * waiting for the rest; the caller answers and closes the connection.
 */
export function readLimited(stream: Readable, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (stream.destroyed) {
      reject(new AbortedError('client closed the request'));
      return;
    }
    const chunks: Buffer[] = [];
    let length = 0;
    const settle = (error: Error | null): void => {
      stream.off('data', onData).off('end', onEnd).off('error', onAbort).off('close', onAbort);
      if (error === null) resolve(Buffer.concat(chunks, length));
      else reject(error);
    };
    const onData = (chunk: Buffer): void => {
      length += chunk.length;
      if (length <= maxBytes) {
        chunks.push(chunk);
        return;
      }
      stream.pause();
      settle(new BodyTooLargeError('body too large'));
    };
    const onEnd = (): void => settle(null);
    // A request body errs only when its connection breaks.
    const onAbort = (): void => settle(new AbortedError('client closed the request'));
    stream.on('data', onData).on('end', onEnd).on('error', onAbort).on('close', onAbort);
  });
}

/**
 * Reads and drops the rest of a refused body for a moment before closing. Closing at once with bytes
 * still unread makes the socket reset, and the client then loses the answer it was sent.
 */
export function linger(request: IncomingMessage): void {
  if (request.complete) return;
  const { socket } = request;
  const timer = setTimeout(() => socket.destroy(), LINGER_MS);
  // A client that goes away after its answer ends only the socket. A kept-alive one outlives the
  // request, so it gives its listener back.
  const stop = (): void => {
    clearTimeout(timer);
    request.off('end', stop);
    socket.off('close', stop);
  };
  request.once('end', stop);
  socket.once('close', stop);
  request.resume();
}
