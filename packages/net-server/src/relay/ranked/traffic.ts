import { Allowance, type PlayerWireEnvelope, packCommand } from '@open-northland/net-protocol';
import { orderBytes } from '../order-bytes.js';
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
/** Over the match, by what an order takes in the recording: about 10 bytes for each soldier. An order to 500
 *  every two seconds lasts for three hours. Both players at their limits, chat included, fill
 *  `MAX_RECORDING_BYTES` only after longer than that. */
const MATCH_ORDER_BYTES = 24 * MIB;
const MATCH_ORDER_BYTES_PER_SECOND = 512;
/** An order counts for at least this part of its JSON, which every client keeps for as long as the match
 *  lasts: a list of nothing but the same soldier would take next to nothing in the recording. */
const LEAST_RECORDED_PART = 1 / 4;
const CHAT_LINES_AT_ONCE = 10;
const CHAT_LINE_REFILL_MS = 2000;
const CHAT_BYTES_AT_ONCE = 8 * KIB;
const CHAT_BYTES_PER_SECOND = 128;

/** Bytes of an order on the opponent's link and in the recording. */
export interface OrderCost {
  readonly sent: number;
  readonly recorded: number;
}

export function costOf(envelope: PlayerWireEnvelope): OrderCost {
  const json = orderBytes(envelope);
  const packed = Buffer.byteLength(JSON.stringify(packCommand({ envelope, sequence: 0 })));
  const recorded = Math.max(packed, Math.ceil(json * LEAST_RECORDED_PART));
  return {
    sent: json + COMMAND_HISTORY_OVERHEAD_BYTES,
    recorded: recorded + COMMAND_HISTORY_OVERHEAD_BYTES,
  };
}

type PlayerTraffic = Readonly<Record<'orders' | 'matchOrders' | 'chatLines' | 'chatBytes', Allowance>>;

/** The budgets of a ranked room's players for what its recording keeps, by token and as long as the room
 *  lasts: neither a new connection nor coming in again brings a fresh one. */
export class RankedTraffic {
  private readonly players = new Map<string, PlayerTraffic>();

  /** Whether the player may give an order that costs this much. */
  hasRoom(token: string, { sent, recorded }: OrderCost, now: number): boolean {
    const { orders, matchOrders } = this.of(token, now);
    return orders.has(now, sent) && matchOrders.has(now, recorded);
  }

  /** The game took the order. */
  ordered(token: string, { sent, recorded }: OrderCost, now: number): void {
    const { orders, matchOrders } = this.of(token, now);
    orders.take(now, sent);
    matchOrders.take(now, recorded);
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
