import type { OnlinePlayers } from '@open-northland/data';
import { type Body, jsonBody } from '../catalog/snapshot.js';
import { errorMessage, type Log } from '../log.js';
import { readCappedBody } from '../upstream/body.js';
import { discardBody, type Fetch, requestUpstream } from '../upstream/request.js';

const MS_PER_SECOND = 1000;
/** How long one count serves, here and in a browser's cache. */
export const ONLINE_MAX_AGE_SECONDS = 30;
/** A relay on another continent answers within a second; a dead one holds each new count this long. */
const RELAY_TIMEOUT_MS = 3000;
const RELAY_HEALTH_MAX_BYTES = 4096;

/** The one field read of a relay's health answer. */
function clientsIn(health: unknown): number {
  const clients =
    typeof health === 'object' && health !== null && 'clients' in health ? health.clients : undefined;
  if (typeof clients !== 'number' || !Number.isSafeInteger(clients) || clients < 0)
    throw new Error('the health answer has no client count');
  return clients;
}

/**
 * The people connected to the relays, summed over those that answer. The relays are asked only when
 * somebody asks here, and at most once in `ONLINE_MAX_AGE_SECONDS`.
 */
export class OnlineCount {
  private counted: { readonly body: Body; readonly atMs: number } | null = null;
  /** The count in flight, which concurrent requests share. */
  private counting: Promise<Body> | null = null;
  /** The relays the last count left out: the log tells when that changes, not at every count. */
  private readonly leftOut = new Set<string>();

  constructor(
    /** The relays' health addresses. */
    private readonly relays: readonly string[],
    private readonly fetchFn: Fetch,
    private readonly log: Log,
    private readonly nowMs: () => number = Date.now,
  ) {}

  current(): Promise<Body> {
    const { counted } = this;
    if (counted !== null && this.nowMs() - counted.atMs < ONLINE_MAX_AGE_SECONDS * MS_PER_SECOND)
      return Promise.resolve(counted.body);
    this.counting ??= this.count().finally(() => {
      this.counting = null;
    });
    return this.counting;
  }

  private async count(): Promise<Body> {
    const answers = await Promise.all(this.relays.map((relay) => this.clientsOf(relay)));
    const answered = answers.filter((clients) => clients !== null);
    const online: OnlinePlayers = {
      players: answered.length === 0 ? null : answered.reduce((sum, clients) => sum + clients, 0),
    };
    const body = jsonBody(online);
    this.counted = { body, atMs: this.nowMs() };
    return body;
  }

  /** Null for a relay that does not answer in time or answers something else. */
  private async clientsOf(relay: string): Promise<number | null> {
    try {
      const response = await requestUpstream(this.fetchFn, relay, RELAY_TIMEOUT_MS);
      if (!response.ok) {
        await discardBody(response);
        throw new Error(`HTTP ${response.status}`);
      }
      const bytes = await readCappedBody(response, RELAY_HEALTH_MAX_BYTES);
      const clients = clientsIn(JSON.parse(new TextDecoder().decode(bytes)));
      if (this.leftOut.delete(relay)) this.log('relay counted again', { relay });
      return clients;
    } catch (error) {
      if (!this.leftOut.has(relay)) this.log('relay not counted', { relay, error: errorMessage(error) });
      this.leftOut.add(relay);
      return null;
    }
  }
}
