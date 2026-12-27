import { AUTH_PREFIX, Auth, type AuthOptions } from '../../src/auth/auth.js';
import { PasswordHasher } from '../../src/auth/passwords.js';
import { type Database, MEMORY_DATABASE, openDatabase } from '../../src/db/database.js';
import { JsonRoutes } from '../../src/http/json-routes.js';
import type { Mail, Mailer } from '../../src/mail/mailer.js';
import { WatchedMailer } from '../../src/mail/watched-mailer.js';
import { startApiServer } from '../../src/server.js';
import { DataStore } from '../../src/store.js';

export const GAME = 'https://game.example';
export const PASSWORD = 'ox and cart';
/** A hash in microseconds: these tests are about who gets in, not about the price of a guess. */
const CHEAP_COST = { N: 16, r: 1, p: 1 };
const START = Date.UTC(2030, 0, 1);

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Headers;
}

/** A server with accounts in memory, its clock in the test's hands. */
export interface AuthServer {
  readonly url: string;
  readonly database: Database;
  readonly auth: Auth;
  /** What went out. */
  readonly mails: readonly Mail[];
  /** Why no mail goes out for now; null when they do. */
  mailFault: string | null;
  /** The lines of the log, as JSON. */
  readonly logged: readonly string[];
  /** Moves every clock of the server, back too. */
  pass(ms: number): void;
  call(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer>;
  /** An account with a password and an address, signed in over the `token` transport. */
  register(name: string, email?: string): Promise<{ id: string; token: string; email: string }>;
  /** Stops the server alone, as a deployment does first. */
  stop(): Promise<void>;
  close(): Promise<void>;
}

export async function startAuthServer(options: Partial<AuthOptions> = {}): Promise<AuthServer> {
  let now = START;
  let steady = 0;
  const { database } = openDatabase(MEMORY_DATABASE);
  const mails: Mail[] = [];
  const logged: string[] = [];
  const keeping: Mailer = {
    send: async (mail) => {
      if (fixture.mailFault !== null) throw new Error(fixture.mailFault);
      mails.push(mail);
    },
  };
  const { mailer = keeping } = options;
  const watched = mailer && new WatchedMailer(mailer);
  const auth = new Auth({
    database,
    enabled: true,
    cookieDomain: null,
    trustForwardedFor: true,
    now: () => now,
    steadyNow: () => steady,
    hasher: new PasswordHasher({ cost: CHEAP_COST }),
    log: (event, fields) => logged.push(JSON.stringify([event, fields])),
    ...options,
    mailer: watched,
  });
  const routes = new JsonRoutes({
    prefixes: [AUTH_PREFIX],
    routes: auth.routes,
    origins: [GAME],
    trustForwardedFor: options.trustForwardedFor ?? true,
    steadyNow: () => steady,
  });
  const server = await startApiServer({
    port: 0,
    host: '127.0.0.1',
    store: new DataStore('unused'),
    mail: watched,
    routes,
  });
  const url = `http://127.0.0.1:${server.port}`;
  const call: AuthServer['call'] = async (method, path, body, headers = {}) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: {
        origin: GAME,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : JSON.parse(text),
      headers: response.headers,
    };
  };
  const fixture: AuthServer = {
    url,
    database,
    auth,
    mails,
    mailFault: null,
    logged,
    pass: (ms) => {
      now += ms;
      steady += Math.max(0, ms);
    },
    call,
    register: async (name, address) => {
      const passwordHash = await auth.hash(PASSWORD);
      const account = auth.accounts.create({ name, terms: 1, passwordHash });
      if (account === null) throw new Error(`${name} is taken`);
      const email = address ?? `${account.id}@mail.example`;
      auth.emails.confirm(account.id, { address: email, language: 'eng' });
      return { id: account.id, token: auth.sessions.start(account.id, 'token'), email };
    },
    stop: () => server.close(),
    close: async () => {
      await server.close().catch(() => undefined);
      database.close();
    },
  };
  return fixture;
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** Every row the database holds, by its table. */
export function everyRow(database: Database): Record<string, readonly unknown[]> {
  const tables = database.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'");
  return Object.fromEntries(tables.map(({ name }) => [name, database.all(`SELECT * FROM ${name}`)]));
}

/** The code a mail brings. */
export const codeOf = (mail: Mail | undefined): string => /^\d{6}$/m.exec(mail?.text ?? '')?.[0] ?? '';
/** Another code than the right one. */
export const wrong = (code: string): string => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

/** The cookie pair a browser would send back after this answer. */
export const cookieOf = (answer: Answer): Record<string, string> => ({
  cookie: answer.headers.get('set-cookie')?.split(';', 1)[0] ?? '',
});
