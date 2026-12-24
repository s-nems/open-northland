import type { OutgoingFetch } from '../../http/outgoing.js';
import { errorMessage, type Log } from '../../log.js';

const TIMEOUT_MS = 8000;
/** Past it a chat that does not answer costs notices, not memory. */
const MOST_WAITING = 50;

/**
 * Posts lines to a chat's webhook one after the other, so they stand there in order. Nothing in the server
 * waits for it: a line that cannot be posted is logged and dropped. The webhook's address is a secret and
 * stays out of the log.
 */
export class NoticeSender {
  private last: Promise<void> = Promise.resolve();
  private waiting = 0;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly fetchFn: OutgoingFetch,
    private readonly log: Log,
  ) {}

  /** Posts what `write` makes when its turn comes; null posts nothing. */
  post(write: () => Promise<string | null>): void {
    if (this.closed) return;
    if (this.waiting >= MOST_WAITING) {
      this.log('notice dropped', { reason: 'too many waiting' });
      return;
    }
    this.waiting += 1;
    this.last = this.last.then(async () => {
      try {
        const content = this.closed ? null : await write();
        if (content !== null) await this.send(content);
      } catch (error) {
        this.log('notice not sent', { host: new URL(this.url).host, error: errorMessage(error) });
      } finally {
        this.waiting -= 1;
      }
    });
  }

  /** Waits until nothing is on its way. */
  idle(): Promise<void> {
    return this.last;
  }

  /** Lets the line under way end and drops the rest. */
  close(): Promise<void> {
    this.closed = true;
    return this.last;
  }

  private async send(content: string): Promise<void> {
    let response: Response;
    try {
      response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Whatever a name spells, it calls nobody.
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw error instanceof Error && error.cause instanceof Error ? error.cause : error;
    }
    await response.body?.cancel();
    if (!response.ok) throw new Error(`answered ${response.status}`);
  }
}
