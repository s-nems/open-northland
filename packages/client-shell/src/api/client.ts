import type { RequestError, SessionTransport } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';

/** Calls to the game's server: accounts, and whatever else needs to know who asks. */

export interface ApiRequest {
  readonly method: 'GET' | 'POST' | 'DELETE';
  /** From the slash after the server's address, with its query. */
  readonly path: string;
  /** Sent as JSON. */
  readonly body?: unknown;
}

export interface ApiReply {
  readonly status: number;
  /** The answer's JSON; undefined for an empty one. */
  readonly body?: unknown;
}

/** How this page reaches the server and keeps its session: a browser and the desktop app differ. */
export interface ApiLink {
  /** Sends the request as whoever is signed in. Rejects when no answer came, and with `ForeignServerError`
   *  when the server must not learn who that is. */
  send(request: ApiRequest): Promise<ApiReply>;
  /** Sends a read everybody may make, without saying who asks. */
  read(request: ApiRequest): Promise<ApiReply>;
  /** What a sign-in over this link asks for. */
  transport(): Promise<SessionTransport>;
}

/** A schema of `packages/data`, as far as a call uses it. */
interface Schema<Value> {
  safeParse(raw: unknown): { readonly success: true; readonly data: Value } | { readonly success: false };
}

/** A route's answers, for a request sent some other way than by `ApiClient.call`. */
export interface ApiRoute<Answer, Refusal extends { readonly error: string }> {
  readonly path: string;
  readonly answer: Schema<Answer>;
  /** What the route may answer instead. */
  readonly refusal: Schema<Refusal>;
}

export interface ApiCall<Answer, Refusal extends { readonly error: string }>
  extends ApiRequest,
    ApiRoute<Answer, Refusal> {
  /** A read the server gives to everybody, under a wildcard origin that forbids credentials. */
  readonly open?: true;
  /** The answer starts a session, or the code it asks for will, so the body says how this page keeps one. */
  readonly signsIn?: true;
}

/** No answer: no link, a server that is down, or a page some proxy put in its place. */
export interface Unreachable {
  readonly error: 'unreachable';
}
export const UNREACHABLE: Unreachable = { error: 'unreachable' };

/** Nothing was sent: a link opened the game with `server`, which must not learn who the player is. */
export interface ForeignServer {
  readonly error: 'foreignServer';
  readonly server: string;
}

/** What a link rejects with in place of sending a request to a foreign server. */
export class ForeignServerError extends Error {
  constructor(readonly server: string) {
    super('the address of this page names a server that must not learn who the player is');
  }
}

export type ApiRefusal<Refusal> =
  | Refusal
  | Unreachable
  | ForeignServer
  | Extract<RequestError, { error: 'internal' }>;
export type ApiResult<Answer, Refusal = RequestError> =
  | { readonly ok: true; readonly value: Answer }
  | { readonly ok: false; readonly error: ApiRefusal<Refusal> };

/** The answer of a route that has nothing to say. */
export const NO_ANSWER: Schema<undefined> = {
  safeParse: (raw) => (raw === undefined ? { success: true, data: undefined } : { success: false }),
};

const HTTP_SUCCESS = 200;
const HTTP_REDIRECT = 300;

/** Refusals that say something of the player's account whatever was asked. */
type AccountNews = 'signedOut' | 'notOffered';

export class ApiClient {
  private readonly listeners: Readonly<Record<AccountNews, Set<() => void>>> = {
    signedOut: new Set(),
    notOffered: new Set(),
  };

  constructor(private readonly link: ApiLink) {}

  /** Asks once and never rejects; the caller words each refusal for the player. */
  call<Answer, Refusal extends { readonly error: string }>(
    call: ApiCall<Answer, Refusal>,
  ): Promise<ApiResult<Answer, Refusal>> {
    return this.readAnswer(call, async () =>
      call.open === true ? this.link.read(bare(call)) : this.link.send(await this.requestOf(call)),
    );
  }

  /** What `ask` brought back from `route`. */
  async readAnswer<Answer, Refusal extends { readonly error: string }>(
    route: ApiRoute<Answer, Refusal>,
    ask: () => Promise<ApiReply>,
  ): Promise<ApiResult<Answer, Refusal>> {
    // Without its query, which may hold what a player typed.
    const path = route.path.split('?')[0];
    let reply: ApiReply;
    try {
      reply = await ask();
    } catch (error) {
      if (error instanceof ForeignServerError) {
        return { ok: false, error: { error: 'foreignServer', server: error.server } };
      }
      diag.warn('api', 'the server did not answer', { path, error: String(error) });
      return { ok: false, error: UNREACHABLE };
    }
    if (reply.status >= HTTP_SUCCESS && reply.status < HTTP_REDIRECT) {
      const answer = route.answer.safeParse(reply.body);
      if (answer.success) return { ok: true, value: answer.data };
    } else {
      const refusal = route.refusal.safeParse(reply.body);
      if (refusal.success) {
        const { error } = refusal.data;
        if (error === 'signedOut' || error === 'notOffered')
          for (const listener of this.listeners[error]) listener();
        return { ok: false, error: refusal.data };
      }
    }
    diag.warn('api', 'an answer this build cannot read', { path, status: reply.status });
    return { ok: false, error: { error: 'internal' } };
  }

  /** Calls `listener` whenever the server says that nobody is signed in here any more, or that it does not offer
   *  what was asked for. */
  onRefusal(news: AccountNews, listener: () => void): void {
    this.listeners[news].add(listener);
  }

  private async requestOf(call: ApiCall<unknown, { readonly error: string }>): Promise<ApiRequest> {
    if (call.signsIn !== true) return bare(call);
    return { ...bare(call), body: { ...Object(call.body), transport: await this.link.transport() } };
  }
}

const bare = ({ method, path, body }: ApiRequest): ApiRequest =>
  body === undefined ? { method, path } : { method, path, body };
