import type { IncomingMessage } from 'node:http';

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const MS_PER_SECOND = 1000;

export interface ServerCookieOptions {
  /** Shares the cookie with every host below this domain; null keeps it to the server's own host. */
  readonly domain: string | null;
  /** Behind a proxy the `Host` header may name the inner address, so it says nothing about the browser. */
  readonly behindProxy: boolean;
}

/** A secret the server leaves in a browser: out of reach of scripts, and sent only by pages of the same site
 *  or when the browser itself opens one of the server's. */
export class ServerCookie {
  constructor(
    private readonly name: string,
    private readonly options: ServerCookieOptions,
  ) {}

  read(request: IncomingMessage): string | null {
    const name = this.nameFor(request);
    for (const pair of request.headers.cookie?.split(';') ?? []) {
      const separator = pair.indexOf('=');
      if (pair.slice(0, separator).trim() === name) return pair.slice(separator + 1).trim();
    }
    return null;
  }

  /** The `Set-Cookie` value that keeps `token` for `lifetimeMs`. */
  keep(request: IncomingMessage, token: string, lifetimeMs: number): string {
    return this.write(request, token, Math.floor(lifetimeMs / MS_PER_SECOND));
  }

  /** The `Set-Cookie` value that removes the cookie. */
  drop(request: IncomingMessage): string {
    return this.write(request, '', 0);
  }

  private write(request: IncomingMessage, value: string, maxAgeSeconds: number): string {
    const { domain } = this.options;
    return [
      `${this.nameFor(request)}=${value}`,
      'Path=/',
      `Max-Age=${maxAgeSeconds}`,
      'HttpOnly',
      'SameSite=Lax',
      ...(this.isLoopback(request) ? [] : ['Secure']),
      ...(domain === null ? [] : [`Domain=${domain}`]),
    ].join('; ');
  }

  /** `__Host-` makes browsers refuse the cookie from any other host, so no neighbour of the domain can
   *  plant one here; sharing it below a domain gives that up. Both prefixes need TLS, which a
   *  loopback server has not. */
  private nameFor(request: IncomingMessage): string {
    if (this.isLoopback(request)) return this.name;
    return this.options.domain === null ? `__Host-${this.name}` : `__Secure-${this.name}`;
  }

  private isLoopback(request: IncomingMessage): boolean {
    return !this.options.behindProxy && LOOPBACK_HOST.test(request.headers.host ?? '');
  }
}
