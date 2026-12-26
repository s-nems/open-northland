import type { IncomingMessage } from 'node:http';

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const HTTP = 'http://';

/** Whether a host, with or without its port, is this machine. */
export const isLoopbackHost = (host: string): boolean => LOOPBACK_HOST.test(host);

const isLoopbackOrigin = (origin: string): boolean =>
  origin.startsWith(HTTP) && isLoopbackHost(origin.slice(HTTP.length));

/** The browser origins that may write: the listed ones and any loopback `http` origin. */
export class AllowedOrigins {
  private readonly listed: ReadonlySet<string>;

  /** `origins` are exact and lowercase. */
  constructor(origins: readonly string[]) {
    this.listed = new Set(origins);
  }

  /** The CORS headers for the request's origin, none without one, null for a refused origin. */
  cors(request: IncomingMessage): Record<string, string> | null {
    const origin = request.headers.origin;
    if (origin === undefined) return {};
    const lower = origin.toLowerCase();
    if (!this.listed.has(lower) && !isLoopbackOrigin(lower)) return null;
    // Without the expose header a page cannot read how long a 429 or 503 asks it to wait.
    return {
      'access-control-allow-origin': origin,
      'access-control-expose-headers': 'Retry-After',
      vary: 'Origin',
    };
  }
}
