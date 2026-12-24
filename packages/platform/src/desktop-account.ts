/** One request to the game's server, under a path of its accounts or of ranked play. */
export interface DesktopServerRequest {
  readonly method: 'GET' | 'POST' | 'DELETE';
  /** From the slash after the server's address, with its query. */
  readonly path: string;
  /** Sent as JSON. */
  readonly body?: unknown;
}

/** What the server answered, without the session's token. */
export interface DesktopServerReply {
  readonly status: number;
  /** The answer's JSON; undefined for an empty one. */
  readonly body?: unknown;
}

/**
 * `window.desktop.account`: the shell talks to the game's server for the page. It alone holds the session's
 * token and never tells the page, so nothing that runs in the page can take it away. `server` is one of the
 * addresses the shell was set up with; any other is refused. Null is no answer at all.
 */
export interface DesktopAccount {
  request(server: string, request: DesktopServerRequest): Promise<DesktopServerReply | null>;
  /**
   * Signs in through another service in the system browser and brings the game's window back. It settles
   * with what the server says of the attempt once the player returned. `linking` adds the login to the
   * account signed in, confirmed with its password. A second call ends the first.
   */
  signInOutside(
    server: string,
    provider: string,
    linking: { readonly password?: string } | null,
  ): Promise<DesktopServerReply | null>;
  /** Names the new account of the sign-in that just came back without one. */
  completeOutside(name: string, terms: number): Promise<DesktopServerReply | null>;
  /** Stops waiting for the browser. */
  cancelOutside(): Promise<void>;
}
