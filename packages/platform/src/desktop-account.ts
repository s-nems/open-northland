import type { ApiReply, ApiRequest } from './api-request.js';

/**
 * `window.desktop.account`: the shell talks to the game's server for the page. It alone holds the session's
 * token and never tells the page, so nothing that runs in the page can take it away. `server` is one of the
 * addresses the shell was set up with; any other is refused. Null is no answer at all.
 */
export interface DesktopAccount {
  /** For the paths of accounts and of ranked play. */
  request(server: string, request: ApiRequest): Promise<ApiReply | null>;
  /**
   * Signs in through another service in the system browser and brings the game's window back. It settles
   * with what the server says of the attempt once the player returned. `linking` adds the login to the
   * account signed in, confirmed with its password. A second call ends the first.
   */
  signInOutside(
    server: string,
    provider: string,
    linking: { readonly password?: string } | null,
  ): Promise<ApiReply | null>;
  /** Names the new account of the sign-in that just came back without one. */
  completeOutside(name: string, terms: number): Promise<ApiReply | null>;
  /** Stops waiting for the browser. */
  cancelOutside(): Promise<void>;
}
