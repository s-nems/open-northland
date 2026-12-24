import { createHash, randomBytes } from 'node:crypto';
import type { OutsideLogin } from '@open-northland/data';
import { outsideProviders } from '../../src/auth/outside/providers.js';
import type { OutgoingFetch } from '../../src/http/outgoing.js';

const CLIENT = { clientId: 'client', clientSecret: 'client-secret' };
const PUBLIC_URL = 'https://api.example';
const HOUR_SECONDS = 3600;

/** Somebody with an account at the other services. */
export interface Person {
  readonly id: string;
  readonly name?: string;
  readonly email?: string;
}

interface SignedIn {
  readonly person: Person;
  readonly query: URLSearchParams;
}

const form = (body: string | undefined) => Object.fromEntries(new URLSearchParams(body));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/**
 * Google and Discord as this server sees them: a page people sign in on, and answers at the services' own
 * addresses, any other of which throws. A code works once, with the client's secret, the address it was
 * sent to and the verifier of its sign-in, as the real ones demand.
 */
export class OutsideServices {
  /** The addresses the server asked, in order. */
  readonly asked: string[] = [];
  /** Answers every question in place of the services, while set. */
  broken: (() => Response) | null = null;
  /** Changes what Google states about a person. */
  claims: Readonly<Record<string, unknown>> = {};
  private readonly codes = new Map<string, SignedIn>();
  private readonly tokens = new Map<string, Person>();

  /** What `Auth` takes to offer these services, both unless named. */
  providers(...names: OutsideLogin[]) {
    const offered: readonly OutsideLogin[] = names.length === 0 ? ['google', 'discord'] : names;
    const clients = Object.fromEntries(offered.map((name) => [name, CLIENT]));
    return outsideProviders({ publicUrl: PUBLIC_URL, clients }, this.fetch);
  }

  /** The person signs in on the page at `url`, or refuses. Returns the path the browser is sent back to. */
  signIn(url: string, person: Person | null): string {
    const page = new URL(url);
    const pages = ['https://accounts.google.com/o/oauth2/v2/auth', 'https://discord.com/oauth2/authorize'];
    const query = page.searchParams;
    if (!pages.includes(`${page.origin}${page.pathname}`) || query.get('client_id') !== CLIENT.clientId) {
      throw new Error(`not a sign-in page: ${url}`);
    }
    const back = new URL(query.get('redirect_uri') ?? '');
    back.searchParams.set('state', query.get('state') ?? '');
    if (person === null) back.searchParams.set('error', 'access_denied');
    else {
      const code = randomBytes(16).toString('hex');
      this.codes.set(code, { person, query });
      back.searchParams.set('code', code);
    }
    if (back.origin !== PUBLIC_URL) throw new Error(`not a registered address: ${back}`);
    return `${back.pathname}${back.search}`;
  }

  readonly fetch: OutgoingFetch = async (url, { method, headers, body }) => {
    this.asked.push(`${method} ${url}`);
    if (this.broken !== null) return this.broken();
    switch (url) {
      case 'https://oauth2.googleapis.com/token': {
        const signedIn = this.redeem(form(body));
        if (signedIn === null) return json({ error: 'invalid_grant' }, 400);
        const { person, query } = signedIn;
        const claims = {
          iss: 'https://accounts.google.com',
          aud: CLIENT.clientId,
          sub: person.id,
          nonce: query.get('nonce'),
          exp: Date.now() / 1000 + HOUR_SECONDS,
          name: person.name,
          email: person.email,
          email_verified: true,
          ...this.claims,
        };
        return json({ id_token: ['{}', JSON.stringify(claims), 'signature'].map(base64url).join('.') });
      }
      case 'https://discord.com/api/oauth2/token': {
        const signedIn = this.redeem(form(body));
        if (signedIn === null) return json({ error: 'invalid_grant' }, 400);
        const token = randomBytes(16).toString('hex');
        this.tokens.set(token, signedIn.person);
        return json({ access_token: token, refresh_token: 'unused', token_type: 'Bearer' });
      }
      case 'https://discord.com/api/v10/users/@me': {
        const person = this.tokens.get(headers.authorization?.replace('Bearer ', '') ?? '');
        if (person === undefined) return json({ message: '401: Unauthorized' }, 401);
        return json({ id: person.id, username: 'somebody', global_name: person.name, email: person.email });
      }
      default:
        throw new Error(`no such service: ${url}`);
    }
  };

  private redeem(sent: Readonly<Record<string, string>>): SignedIn | null {
    const signedIn = this.codes.get(sent.code ?? '');
    this.codes.delete(sent.code ?? '');
    const right =
      sent.grant_type === 'authorization_code' &&
      sent.client_id === CLIENT.clientId &&
      sent.client_secret === CLIENT.clientSecret &&
      sent.redirect_uri === signedIn?.query.get('redirect_uri') &&
      signedIn?.query.get('code_challenge_method') === 'S256' &&
      challengeOf(sent.code_verifier ?? '') === signedIn.query.get('code_challenge');
    return right ? (signedIn ?? null) : null;
  }
}

export const challengeOf = (verifier: string): string =>
  createHash('sha256').update(verifier).digest('base64url');

const base64url = (text: string): string => Buffer.from(text).toString('base64url');
