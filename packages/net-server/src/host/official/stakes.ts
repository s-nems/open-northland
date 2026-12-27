import {
  type AccountId,
  MAX_OFFICIAL_ROOMS,
  OFFICIAL_ROUTES,
  type OfficialStakesAnswer,
  parseStakesAnswer,
} from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay/relay-log.js';
import type { OfficialApi } from './api-client.js';

/** Players wait for the number, and it is out of date once their match starts: a few quick tries. */
const TRIES = 4;
const RETRY_MS = 3000;
/** Rooms asked about at once, all of them in a new season; people who hop between rooms push out the oldest. */
const MAX_ASKED = MAX_OFFICIAL_ROOMS;

interface Question {
  readonly accounts: readonly AccountId[];
  triesLeft: number;
  /** On the monotonic clock. */
  dueAt: number;
  asking: boolean;
}

/** Asks the accounts server how the players of a room stand and what a match between them is worth. */
export class Stakes {
  /** By the accounts, whatever their order. */
  private readonly asked = new Map<string, Question>();

  constructor(
    private readonly api: Pick<OfficialApi, 'ask'>,
    private readonly tell: (answer: OfficialStakesAnswer) => void,
    private readonly log: RelayLog,
  ) {}

  /** Asked again before the answer came, the question goes out anew: points may have moved meanwhile. */
  ask(accounts: readonly AccountId[]): void {
    const room = [...accounts].sort().join(' ');
    const [oldest] = this.asked.keys();
    if (!this.asked.has(room) && this.asked.size >= MAX_ASKED && oldest !== undefined)
      this.asked.delete(oldest);
    this.asked.set(room, { accounts, triesLeft: TRIES, dueAt: 0, asking: false });
  }

  /** `now` is monotonic. */
  poll(now: number): void {
    for (const [room, question] of this.asked) {
      if (question.asking || now < question.dueAt) continue;
      question.asking = true;
      question.triesLeft--;
      question.dueAt = now + RETRY_MS;
      this.put(room, question)
        .catch((err: unknown) => this.log('ranked stakes fault', faultFields(err)))
        .finally(() => {
          question.asking = false;
        });
    }
  }

  private async put(room: string, question: Question): Promise<void> {
    const body = { accounts: question.accounts };
    const answer = await this.api.ask('POST', OFFICIAL_ROUTES.stakes, body, parseStakesAnswer);
    // A newer question of the same room has, or waits for, a newer answer.
    if (this.asked.get(room) !== question) return;
    const again = !answer.ok && answer.remedy === 'later' && question.triesLeft > 0;
    if (!again) this.asked.delete(room);
    if (answer.ok) this.tell(answer.body);
    else if (!again) this.log('ranked stakes unknown', { reason: answer.reason });
  }
}
