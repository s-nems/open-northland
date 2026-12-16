import { GOOD_GOLD, GOOD_IRON } from '@open-northland/content/catalog/ids/economy/goods';
import { JOB_CARRIER, JOB_COLLECTOR, JOB_SCOUT } from '@open-northland/content/catalog/jobs';
import { PROFESSIONS } from '@open-northland/content/catalog/professions';
import { formatMessage, messages, professionLabel } from '@open-northland/i18n';
import type { TradePick } from './rows.js';

/** The trades anyone may take, which a search for who could take them would list whole. */
const OPEN_TRADES: ReadonlySet<number> = new Set([JOB_COLLECTOR, JOB_CARRIER, JOB_SCOUT]);

/** The gathered goods the tribes gate behind experience (`needforgood`), each a collector pick; the key
 *  is the good's slug. */
const GATED_GATHER_GOODS = [
  { goodType: GOOD_IRON, key: 'iron' },
  { goodType: GOOD_GOLD, key: 'gold' },
] as const;

export interface CanBecomeOption {
  readonly pick: TradePick;
  readonly label: string;
  /** The good whose icon stands for the pick: the gathered good, else the trade's own. */
  readonly goodId?: string;
}

/** What the residents window's "can become" filter offers, in picker order: every trade but the open
 *  ones, and a collector of each gated good where the plain collector would stand. */
export function canBecomeOptions(): CanBecomeOption[] {
  const goods = messages().goods;
  return PROFESSIONS.flatMap((profession): CanBecomeOption[] => {
    if (profession.jobType === JOB_COLLECTOR) {
      return GATED_GATHER_GOODS.map(({ goodType, key }) => ({
        pick: { jobType: JOB_COLLECTOR, goodType },
        label: formatMessage(messages().hud.residentsWindow.collectorOf, { good: goods[key] }),
        goodId: key,
      }));
    }
    if (OPEN_TRADES.has(profession.jobType)) return [];
    return [
      {
        pick: { jobType: profession.jobType, goodType: null },
        label: professionLabel(profession.key),
        ...(profession.icon === undefined ? {} : { goodId: profession.icon }),
      },
    ];
  });
}
