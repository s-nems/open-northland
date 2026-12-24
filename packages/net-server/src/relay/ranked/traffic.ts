import { Allowance } from '@open-northland/net-protocol';
import { COMMAND_HISTORY_OVERHEAD_BYTES } from '../snapshots/catch-up.js';

const MS_PER_SECOND = 1000;
const KIB = 1024;
const MIB = 1024 * KIB;

/**
 * What one player may send in a ranked room. An order to 1000 soldiers takes 34 KB, one to 300 about 10 KB:
 * the first pair lets the larger one through 60 times at once and twice a second from there, and keeps a
 * flood from choking the opponent's link.
 */
const ORDERS_AT_ONCE_BYTES = 2 * MIB;
const ORDER_BYTES_PER_SECOND = 64 * KIB;
/** Over the match: 2000 orders to 300 soldiers and what the second line gives back. Both players at their
 *  limits, chat included, fill `MAX_RECORDING_BYTES` only after more than two and a half hours. */
const MATCH_ORDER_BYTES = 20 * MIB;
const MATCH_ORDER_BYTES_PER_SECOND = KIB;
const CHAT_LINES_AT_ONCE = 10;
const CHAT_LINE_REFILL_MS = 2000;
const CHAT_BYTES_AT_ONCE = 8 * KIB;
const CHAT_BYTES_PER_SECOND = 128;

type PlayerTraffic = Readonly<Record<'orders' | 'matchOrders' | 'chatLines' | 'chatBytes', Allowance>>;

/** The budgets of a ranked room's players for what its recording keeps, by token and as long as the room
 *  lasts: neither a new connection nor coming in again brings a fresh one. */
export class RankedTraffic {
  private readonly players = new Map<string, PlayerTraffic>();

  /** Whether the player may give an order of `bytes` as JSON, which it is then charged for. */
  order(token: string, bytes: number, now: number): boolean {
    const { orders, matchOrders } = this.of(token, now);
    return takeBoth(orders, matchOrders, bytes + COMMAND_HISTORY_OVERHEAD_BYTES, now);
  }

  /** Whether the player may say `text`, which it is then charged for. */
  line(token: string, text: string, now: number): boolean {
    const { chatLines, chatBytes } = this.of(token, now);
    return chatLines.has(now) && chatBytes.take(now, Buffer.byteLength(text)) && chatLines.take(now);
  }

  private of(token: string, now: number): PlayerTraffic {
    let player = this.players.get(token);
    if (player === undefined) {
      player = {
        orders: byteAllowance(ORDERS_AT_ONCE_BYTES, ORDER_BYTES_PER_SECOND, now),
        matchOrders: byteAllowance(MATCH_ORDER_BYTES, MATCH_ORDER_BYTES_PER_SECOND, now),
        chatLines: new Allowance(CHAT_LINES_AT_ONCE, CHAT_LINE_REFILL_MS, now),
        chatBytes: byteAllowance(CHAT_BYTES_AT_ONCE, CHAT_BYTES_PER_SECOND, now),
      };
      this.players.set(token, player);
    }
    return player;
  }
}

function byteAllowance(atOnce: number, perSecond: number, now: number): Allowance {
  return new Allowance(atOnce, MS_PER_SECOND / perSecond, now);
}

function takeBoth(first: Allowance, second: Allowance, bytes: number, now: number): boolean {
  return first.has(now, bytes) && second.take(now, bytes) && first.take(now, bytes);
}
