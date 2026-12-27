import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIP, isIPv6 } from 'node:net';

const KEY_SECRET_BYTES = 32;
/** An IPv6 client usually holds a whole /64. */
const IPV6_CLIENT_BITS = 64;
/** What several clients share and one alone may hold, with the multiple of one client's limits all of them get:
 *  a /56 is a household or a site, a /48 one customer of a host or many phones of a mobile network. */
const IPV6_NETWORKS = [
  { bits: 56, share: 3 },
  { bits: 48, share: 10 },
] as const;
const IPV6_GROUPS = 8;
const DIGITS_PER_GROUP = 4;
const BITS_PER_DIGIT = 4;
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/** The proxy's last `X-Forwarded-For` entry when trusted, else the socket's peer. For limits only: it is
 *  never stored or logged. */
export function clientAddress(request: IncomingMessage, trustForwardedFor: boolean): string {
  const socket = request.socket.remoteAddress ?? '';
  if (!trustForwardedFor) return socket;
  const header = request.headers['x-forwarded-for'];
  const forwarded = (Array.isArray(header) ? header.at(-1) : header)?.split(',').at(-1)?.trim();
  return forwarded !== undefined && isIP(forwarded) !== 0 ? forwarded : socket;
}

/** A limiter's keys for one client. */
export interface ClientKeys {
  /** The client's own. */
  readonly key: string;
  /** Everything a use counts against: its own key, and those of the IPv6 networks it is in, which may use
   *  `share` times one client's limits. */
  readonly counted: readonly { readonly key: string; readonly share: number }[];
}

/**
 * Turns client addresses into limiter keys: an HMAC under a secret made at start, so the address itself
 * is never kept and the keys mean nothing after a restart.
 */
export class ClientKeyring {
  private readonly secret = randomBytes(KEY_SECRET_BYTES);

  keysOf(address: string): ClientKeys {
    const digits = ipv6Digits(address);
    if (digits === null) {
      const key = this.keyOf(IPV4_MAPPED.exec(address)?.[1] ?? address);
      return { key, counted: [{ key, share: 1 }] };
    }
    const under = (bits: number): string => this.keyOf(`${digits.slice(0, bits / BITS_PER_DIGIT)}/${bits}`);
    const key = under(IPV6_CLIENT_BITS);
    const networks = IPV6_NETWORKS.map(({ bits, share }) => ({ key: under(bits), share }));
    return { key, counted: [{ key, share: 1 }, ...networks] };
  }

  private keyOf(client: string): string {
    return createHmac('sha256', this.secret).update(client).digest('base64url');
  }
}

/** The 32 hex digits of an IPv6 address, or null for any other address. */
function ipv6Digits(address: string): string | null {
  if (IPV4_MAPPED.test(address) || !isIPv6(address)) return null;
  const [head = '', tail = ''] = address.toLowerCase().split('%', 1)[0]?.split('::') ?? [];
  const front = head === '' ? [] : head.split(':');
  const back = tail === '' ? [] : tail.split(':');
  const left = Math.max(0, IPV6_GROUPS - front.length - back.length);
  return [...front, ...Array<string>(left).fill(''), ...back]
    .map((group) => group.padStart(DIGITS_PER_GROUP, '0'))
    .join('');
}
