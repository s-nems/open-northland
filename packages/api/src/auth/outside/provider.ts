import type { OutsideLogin } from '@open-northland/data';
import type { OutgoingFetch } from '../../http/outgoing.js';
import { sha256 } from '../secrets.js';

/** What a service gave the operator who registered this server with it. */
export interface ClientCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface ProviderOptions extends ClientCredentials {
  /** This server's callback, exactly as registered with the service. */
  readonly redirectUri: string;
  readonly fetch: OutgoingFetch;
}

/** The random texts of one sign-in. */
export interface SignInSecrets {
  /** Comes back with the browser and says which sign-in it is. */
  readonly state: string;
  /** Proves to the service that who asks for the person is who sent them there (PKCE). */
  readonly verifier: string;
  /** Ties the service's statement about the person to this sign-in. */
  readonly nonce: string;
}

export interface OutsidePerson {
  /** The service's own id of the person, which never changes. */
  readonly subject: string;
  /** Names the person goes by there, the best first. Only offered to the player, never stored. */
  readonly names: readonly string[];
}

/** Another service that says who somebody is. */
export interface OutsideProvider {
  readonly name: OutsideLogin;
  /** The page where the person signs in to the service and agrees. */
  signInUrl(secrets: SignInSecrets): string;
  /** Who came back with `code`. Throws when the service does not say. */
  identify(code: string, secrets: SignInSecrets): Promise<OutsidePerson>;
}

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' } as const;

export function signInAddress(
  page: string,
  options: ProviderOptions,
  { state, verifier }: SignInSecrets,
  more: Readonly<Record<string, string>>,
): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
    ...more,
  });
  return `${page}?${query}`;
}

/** The form that exchanges a sign-in's code, the same for both services. */
export function codeForm(options: ProviderOptions, code: string, { verifier }: SignInSecrets): string {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: options.clientId,
    client_secret: options.clientSecret,
    redirect_uri: options.redirectUri,
    code_verifier: verifier,
  }).toString();
}

/** A text of a service's answer, bounded, or an error that names only the field. */
export function textOf(answer: Readonly<Record<string, unknown>>, field: string, max: number): string {
  const value = answer[field];
  if (typeof value !== 'string' || value === '' || value.length > max) throw new Error(`no usable ${field}`);
  return value;
}

/** RFC 7636, `S256`. */
export function pkceChallenge(verifier: string): string {
  return sha256(verifier).toString('base64url');
}
