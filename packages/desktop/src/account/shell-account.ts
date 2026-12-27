import { AccountError, OAuthAttemptAnswer, type SignInEnding } from '@open-northland/data';
import {
  type ApiFetch,
  type ApiReply,
  type ApiRequest,
  askServer,
} from '@open-northland/platform/api-request';
import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import { createPortSignIn } from '@open-northland/platform/port-sign-in';
import { readSessionToken } from '@open-northland/platform/session-token';
import { openDoor } from './door.js';
import type { SessionFile, ShellSession } from './session-file.js';

export interface ShellAccountSetup {
  /** The addresses of the server this shell was set up with; the token goes nowhere else. */
  readonly servers: readonly string[];
  readonly file: SessionFile;
  readonly fetch: ApiFetch;
  readonly openBrowser: (url: string) => Promise<void>;
  /** Brings the game's window to the front. */
  readonly showGame: () => void;
  /** The page the browser shows at the end. */
  readonly landing: (ending: SignInEnding) => string;
  readonly report: (problem: string, error: unknown) => void;
}

/** How the sign-in ended by the server's answer to a code; null while it goes on, since the code was made up. */
function endingOf(reply: ApiReply | null): SignInEnding | null {
  const state = OAuthAttemptAnswer.safeParse(reply?.body).data?.state;
  if (state !== undefined) return state === 'pending' ? null : 'done';
  return AccountError.safeParse(reply?.body).data?.error === 'signInCancelled' ? 'cancelled' : 'failed';
}

/** The account's side of the shell: requests with the token, which stays here, and sign-ins in the browser. */
export function createShellAccount(setup: ShellAccountSetup): DesktopAccount {
  /** Read from the disk at the first request, since opening it may ask the player for their keychain. */
  let session: Promise<ShellSession | null> | null = null;

  const keep = async (next: ShellSession | null): Promise<void> => {
    session = Promise.resolve(next);
    try {
      await setup.file.write(next);
    } catch (error) {
      // The player stays signed in until the game closes.
      setup.report('The session was not stored', error);
    }
  };

  const request = async (server: string, asked: ApiRequest): Promise<ApiReply | null> => {
    if (!setup.servers.includes(server)) return null;
    session ??= setup.file.read();
    const held = await session;
    // Of another server, as after a change of its address: worth nothing there.
    const sent = held !== null && setup.servers.includes(held.server) ? held.token : null;
    const answered = await askServer(setup.fetch, server, asked, { token: sent }).catch(() => null);
    if (answered === null) return null;
    const { reply, token } = readSessionToken(asked.path, answered);
    if (typeof token === 'string') await keep({ server, token });
    // A late answer about an older session says nothing about the one that began since.
    else if (token === null && (await session)?.token === sent) await keep(null);
    return reply;
  };

  const signIn = createPortSignIn({
    request,
    landings: (takeIn) =>
      openDoor((landing, show) => {
        const awaited = takeIn(landing, (reply) => {
          const ending = endingOf(reply);
          show(setup.landing(ending ?? 'failed'));
          if (ending !== null) setup.showGame();
        });
        // Some page knocked at the port, or an older sign-in of another run came back.
        if (!awaited) show(setup.landing('failed'));
      }),
    open: setup.openBrowser,
  });
  return { request, ...signIn };
}
