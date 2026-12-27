import type { IncomingMessage } from 'node:http';
import {
  type AccountAnswer,
  ConfirmRequest,
  checkAccountName,
  type OAuthAttemptAnswer,
  OAuthAttemptRequest,
  OAuthBeginRequest,
  type OAuthBegunAnswer,
  OAuthCompleteRequest,
  OUTSIDE_LOGINS,
  type OutsideLogin,
  type SignInEnding,
} from '@open-northland/data';
import { type JsonAnswer, OK } from '../../http/answering.js';
import { bodyRoute, type JsonRoute, plainRoute } from '../../http/json-routes.js';
import { refused } from '../../http/refusal.js';
import { errorMessage } from '../../log.js';
import type { Auth } from '../auth.js';
import type { ServerCookie } from '../cookies.js';
import { ATTEMPT_POLLS } from '../limits.js';
import { isReservedName } from '../name-key.js';
import { newAccountName, openAccount } from '../open-account.js';
import { accountRefused } from '../refusals.js';
import { isToken, newToken, sameSecret } from '../secrets.js';
import {
  type Attempt,
  type AttemptStage,
  BROWSER_KNOWN_MS,
  type Linking,
  type SignInAttempts,
} from './attempts.js';
import { CALLBACK_HEADERS, callbackPage } from './callback-page.js';
import type { OutsideProvider } from './provider.js';

const FOUND = 302;
/** Far above any code either service gives. */
const MAX_PROVIDER_CODE = 2048;
/** How OAuth says that the person refused. Any other such word is for the operator's log. */
const REFUSED_BY_PERSON = 'access_denied';
const ERROR_WORD = /^\w{1,40}$/;
const PENDING: OAuthAttemptAnswer = { state: 'pending' };

const oauthRoute = (step: string): RegExp =>
  new RegExp(`^/v1/auth/oauth/(${OUTSIDE_LOGINS.join('|')})/${step}$`);

/** Signing in through another service, and adding or removing such a login. `browsers` is the cookie by
 *  which a browser that began a sign-in is known. */
export function outsideRoutes(
  auth: Auth,
  attempts: SignInAttempts,
  browsers: ServerCookie,
): readonly JsonRoute[] {
  const offered = (name: string | undefined): OutsideProvider => {
    const provider = auth.provider(name ?? '');
    if (provider === null) throw refused({ error: 'notOffered' });
    return provider;
  };

  /** The attempt a request asks about, for who began it only. */
  const ownAttempt = (request: IncomingMessage, body: { attempt: string; verifier?: string | undefined }) => {
    const attempt = attempts.ofBeginner(body.attempt, browsers.read(request), body.verifier);
    if (attempt === null) throw accountRefused({ error: 'attemptEnded' });
    return attempt;
  };

  return [
    bodyRoute('POST', oauthRoute('begin'), OAuthBeginRequest, async ({ request, params, body, address }) => {
      const provider = offered(params[0]);
      auth.limits.outsideSignIn(address);
      const linking = body.link
        ? await linkingOf(auth, request, provider.name, body.password, address)
        : null;
      const { transport, redirectPort: port, challenge } = body;
      const app = port === undefined || challenge === undefined ? null : { port, challenge };
      // One cookie serves every attempt of a browser, so a second tab does not end the first one's.
      const held = browsers.read(request) ?? '';
      const browser = isToken(held) ? held : newToken();
      const { id, attempt } = attempts.begin({ provider, transport, linking, beginner: app ?? browser });
      const answer: OAuthBegunAnswer = { url: provider.signInUrl(attempt.secrets), attempt: id };
      const cookie = { 'set-cookie': browsers.keep(request, browser, BROWSER_KNOWN_MS) };
      return { status: OK, body: answer, headers: app === null ? cookie : {} };
    }),

    // Where the other service sends the browser. Nothing takes effect here: what came of it waits for
    // whoever began.
    plainRoute('GET', oauthRoute('callback'), async ({ request, params }) => {
      const page = (ending: SignInEnding): JsonAnswer => ({
        status: OK,
        html: callbackPage(ending, request.headers['accept-language']),
        headers: CALLBACK_HEADERS,
      });
      const query = new URLSearchParams(request.url?.split('?')[1]);
      const attempt = attempts.comeBack(query.get('state') ?? '', params[0], browsers.read(request));
      if (attempt === null) return page('failed');
      const stage = await outcome(auth, attempt, query);
      attempts.settle(attempt, stage);
      if (typeof attempt.beginner !== 'string') {
        const told = stage.at === 'known' ? { code: stage.code ?? '' } : { error: stage.error };
        const back = new URLSearchParams({ ...told, state: attempt.secrets.state });
        const location = `http://127.0.0.1:${attempt.beginner.port}/?${back}`;
        return { status: FOUND, headers: { ...CALLBACK_HEADERS, location } };
      }
      if (stage.at === 'known') return page('done');
      return page(stage.error === 'signInCancelled' ? 'cancelled' : 'failed');
    }),

    {
      ...bodyRoute('POST', /^\/v1\/auth\/oauth\/attempt$/, OAuthAttemptRequest, ({ request, body }) => {
        const attempt = ownAttempt(request, body);
        const { stage, provider } = attempt;
        if (stage.at === 'failed') {
          attempts.end(attempt);
          throw accountRefused({ error: stage.error });
        }
        if (stage.at !== 'known') return { status: OK, body: PENDING };
        if (stage.code !== null) {
          // An app without the code is not on the machine where the person signed in: tell it nothing.
          if (!sameSecret(stage.code, body.code ?? '')) return { status: OK, body: PENDING };
          attempts.settle(attempt, { ...stage, code: null });
        }
        if (attempt.linking !== null) {
          attempts.end(attempt);
          return link(auth, request, attempt.linking, provider.name, stage.person.subject);
        }
        const holder = auth.outsideLogins.holder(provider.name, stage.person.subject);
        const account = holder === null ? null : auth.accounts.byId(holder);
        if (account === null) {
          const suggestedName = stage.person.names.map((name) => freeName(auth, name)).find(Boolean);
          const answer: OAuthAttemptAnswer = {
            state: 'needsName',
            ...(suggestedName ? { suggestedName } : {}),
          };
          return { status: OK, body: answer };
        }
        attempts.end(attempt);
        const signedIn = auth.signIn(request, account, attempt.transport);
        const answer: OAuthAttemptAnswer = { state: 'done', ...signedIn.body };
        return { status: OK, body: answer, headers: signedIn.headers };
      }),
      budget: ATTEMPT_POLLS,
    },

    bodyRoute('POST', /^\/v1\/auth\/oauth\/complete$/, OAuthCompleteRequest, ({ request, body }) => {
      const attempt = ownAttempt(request, body);
      const { stage, provider, transport } = attempt;
      // Only after `attempt` said `needsName`, which it does not to an app that never got its code.
      if (stage.at !== 'known' || stage.code !== null || attempt.linking !== null) {
        throw accountRefused({ error: 'attemptEnded' });
      }
      const name = newAccountName(auth, body.name, body.terms);
      const newcomer = { name, passwordHash: null, transport };
      const answer = openAccount(auth, request, newcomer, (account) => {
        const error = auth.outsideLogins.add(account.id, provider.name, stage.person.subject);
        if (error !== null) throw accountRefused({ error });
      });
      attempts.end(attempt);
      return answer;
    }),

    bodyRoute('POST', oauthRoute('remove'), ConfirmRequest, async ({ request, params, body, address }) => {
      const session = auth.requireSession(request);
      const account = await auth.confirmed(session, body.password, address);
      const { logins } = auth.view(account);
      const removed = logins.find((login) => login === params[0]);
      if (removed === undefined || removed === 'password') throw refused({ error: 'notFound' });
      // A service this server is no longer registered with lets nobody in.
      const ways = logins.filter((login) => login === 'password' || auth.provider(login) !== null);
      if (ways.every((login) => login === removed)) throw accountRefused({ error: 'lastLogin' });
      auth.database.transaction(() => {
        auth.outsideLogins.remove(account.id, removed);
        // Whoever came in by that login goes with it.
        auth.sessions.endOthers(account.id, session.id);
      });
      const answer: AccountAnswer = { account: auth.view(account) };
      return { status: OK, body: answer };
    }),
  ];
}

/** Who adds a login to their account, once they confirmed it as for a new password. */
async function linkingOf(
  auth: Auth,
  request: IncomingMessage,
  provider: OutsideLogin,
  password: string | undefined,
  address: string,
): Promise<Linking> {
  const session = auth.requireSession(request);
  const account = await auth.confirmed(session, password, address);
  if (auth.outsideLogins.of(account.id).includes(provider)) throw accountRefused({ error: 'loginExists' });
  return { accountId: account.id, sessionId: session.id };
}

/** Adds the login, if the session that asked for it still holds. */
function link(
  auth: Auth,
  request: IncomingMessage,
  { accountId, sessionId }: Linking,
  provider: OutsideLogin,
  subject: string,
): JsonAnswer {
  const account = auth.accounts.byId(accountId);
  if (auth.sessionOf(request)?.id !== sessionId || account === null) throw refused({ error: 'signedOut' });
  const error = auth.outsideLogins.add(accountId, provider, subject);
  if (error !== null) throw accountRefused({ error });
  const answer: OAuthAttemptAnswer = { state: 'done', account: auth.view(account) };
  return { status: OK, body: answer };
}

/** What the other service says about a browser that came back from it. */
async function outcome(
  auth: Auth,
  { provider, secrets, beginner }: Attempt,
  query: URLSearchParams,
): Promise<Extract<AttemptStage, { at: 'known' | 'failed' }>> {
  const refusal = query.get('error') ?? '';
  if (refusal === REFUSED_BY_PERSON) return { at: 'failed', error: 'signInCancelled' };
  try {
    if (ERROR_WORD.test(refusal)) throw new Error(`the browser came back with ${refusal}`);
    const code = query.get('code') ?? '';
    if (code === '' || code.length > MAX_PROVIDER_CODE) throw new Error('the browser brought no usable code');
    const person = await provider.identify(code, secrets);
    return { at: 'known', person, code: typeof beginner === 'string' ? null : newToken() };
  } catch (error) {
    auth.log('outside sign-in failed', { provider: provider.name, error: errorMessage(error) });
    return { at: 'failed', error: 'providerFailed' };
  }
}

/** A name of the person elsewhere, if an account here may have it. */
function freeName(auth: Auth, raw: string): string | null {
  const checked = checkAccountName(raw);
  if (!checked.ok || isReservedName(checked.name)) return null;
  return auth.accounts.isFree(checked.name) ? checked.name : null;
}
