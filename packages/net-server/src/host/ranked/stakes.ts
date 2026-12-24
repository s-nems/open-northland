import {
  type AccountId,
  OFFICIAL_ROUTES,
  parseStakesAnswer,
  type RankedStakes,
} from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay/relay-log.js';
import type { RankedApi } from './api-client.js';

/** Players wait for the number, and it is out of date once their match starts: a few quick tries. */
const TRIES = 4;
const RETRY_MS = 3000;
/** Pairs asked about at once; people who hop between rooms push out the oldest. */
const MAX_ASKED = 64;

interface Question {
  readonly accounts: readonly [AccountId, AccountId];
  triesLeft: number;
  /** On the monotonic clock. */
  dueAt: number;
  asking: boolean;
}

/** Asks the accounts server what a match between two players is worth. */
export class Stakes {
  /** By both accounts, whatever their order. */
  private readonly asked = new Map<string, Question>();

  constructor(
    private readonly api: Pick<RankedApi, 'ask'>,
    private readonly tell: (stakes: RankedStakes) => void,
    private readonly log: RelayLog,
  ) {}

  ask(a: AccountId, b: AccountId): void {
    const pair = [a, b].sort().join(' ');
    if (this.asked.has(pair)) return;
    const [oldest] = this.asked.keys();
    if (this.asked.size >= MAX_ASKED && oldest !== undefined) this.asked.delete(oldest);
    this.asked.set(pair, { accounts: [a, b], triesLeft: TRIES, dueAt: 0, asking: false });
  }

  /** `now` is monotonic. */
  poll(now: number): void {
    for (const [pair, question] of this.asked) {
      if (question.asking || now < question.dueAt) continue;
      question.asking = true;
      question.triesLeft--;
      question.dueAt = now + RETRY_MS;
      this.put(pair, question)
        .catch((err: unknown) => this.log('ranked stakes fault', faultFields(err)))
        .finally(() => {
          question.asking = false;
        });
    }
  }

  private async put(pair: string, question: Question): Promise<void> {
    const body = { accounts: question.accounts };
    const answer = await this.api.ask('POST', OFFICIAL_ROUTES.stakes, body, parseStakesAnswer);
    const again = !answer.ok && answer.remedy === 'later' && question.triesLeft > 0;
    if (!again && this.asked.get(pair) === question) this.asked.delete(pair);
    if (answer.ok) this.tell(answer.body.stakes);
    else if (!again) this.log('ranked stakes unknown', { reason: answer.reason });
  }
}
