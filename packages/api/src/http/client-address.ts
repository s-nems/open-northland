import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIP, isIPv6 } from 'node:net';

const KEY_SECRET_BYTES = 32;
/** An IPv6 client usually holds a whole /64, so its first four groups are one client. */
const IPV6_CLIENT_GROUPS = 4;
/** One site or household usually holds a /56: its /64s share a coarser limit as well. */
const IPV6_NETWORK_BITS = 56;
const BITS_PER_GROUP = 16;
const HEX = 16;
const IPV6_GROUPS = 8;
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/** A /56's limits, as a multiple of one client's. */
export const NETWORK_LIMIT_FACTOR = 3;

/** The proxy's last `X-Forwarded-For` entry when trusted, else the socket's peer. For limits only: it is
 *  never stored or logged. */
export function clientAddress(request: IncomingMessage, trustForwardedFor: boolean): string {
  const socket = request.socket.remoteAddress ?? '';
  if (!trustForwardedFor) return socket;
  const header = request.headers['x-forwarded-for'];
  const forwarded = (Array.isArray(header) ? header.at(-1) : header)?.split(',').at(-1)?.trim();
  return forwarded !== undefined && isIP(forwarded) !== 0 ? forwarded : socket;
}

/** A limiter's keys for one client: its own, and its IPv6 /56 shared with its neighbours. */
export interface ClientKeys {
  readonly key: string;
  readonly network: string | null;
}

/**
 * Turns client addresses into limiter keys: an HMAC under a secret made at start, so the address itself
 * is never kept and the keys mean nothing after a restart. IPv6 clients share one key per /64 and one
 * per /56.
 */
export class ClientKeyring {
  private readonly secret = randomBytes(KEY_SECRET_BYTES);

  keysOf(address: string): ClientKeys {
    const network = networkOf(address);
    return {
      key: this.keyOf(clientOf(address)),
      network: network === null ? null : this.keyOf(`net:${network}`),
    };
  }

  private keyOf(client: string): string {
    return createHmac('sha256', this.secret).update(client).digest('base64url');
  }
}

/** The eight groups of an IPv6 address as numbers, or null for any other address. */
function ipv6Groups(address: string): number[] | null {
  if (IPV4_MAPPED.test(address) || !isIPv6(address)) return null;
  const [head = '', tail = ''] = address.toLowerCase().split('%', 1)[0]?.split('::') ?? [];
  const front = head === '' ? [] : head.split(':');
  const back = tail === '' ? [] : tail.split(':');
  const groups = address.includes('::')
    ? [...front, ...Array<string>(Math.max(0, IPV6_GROUPS - front.length - back.length)).fill('0'), ...back]
    : front;
  return groups.map((group) => Number.parseInt(group, HEX) || 0);
}

function clientOf(address: string): string {
  const mapped = IPV4_MAPPED.exec(address)?.[1];
  if (mapped !== undefined) return mapped;
  const groups = ipv6Groups(address);
  if (groups === null) return address;
  return groups
    .slice(0, IPV6_CLIENT_GROUPS)
    .map((group) => group.toString(HEX))
    .join(':');
}

/** The address's IPv6 /56 as text, or null for IPv4. */
function networkOf(address: string): string | null {
  const groups = ipv6Groups(address);
  if (groups === null) return null;
  const whole = Math.floor(IPV6_NETWORK_BITS / BITS_PER_GROUP);
  const partBits = IPV6_NETWORK_BITS % BITS_PER_GROUP;
  const prefix = groups.slice(0, whole);
  prefix.push((groups[whole] ?? 0) >> (BITS_PER_GROUP - partBits));
  return `${prefix.map((group) => group.toString(HEX)).join(':')}/${IPV6_NETWORK_BITS}`;
}
