import { askService, jsonObject } from '../../http/outgoing.js';
import {
  codeForm,
  FORM,
  type OutsidePerson,
  type OutsideProvider,
  type ProviderOptions,
  type SignInSecrets,
  signInAddress,
  textOf,
} from './provider.js';

const SIGN_IN_PAGE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKENS = 'https://oauth2.googleapis.com/token';
/** Google signs its statements by either name. */
const ISSUERS: readonly unknown[] = ['https://accounts.google.com', 'accounts.google.com'];
const MAX_SUBJECT = 255;
const MAX_ID_TOKEN = 16_384;
const MS_PER_SECOND = 1000;

/** Sign-in with Google, by OpenID Connect. `openid` alone asks for no name, picture or e-mail address. */
export class GoogleProvider implements OutsideProvider {
  readonly name = 'google';

  constructor(private readonly options: ProviderOptions) {}

  signInUrl(secrets: SignInSecrets): string {
    return signInAddress(SIGN_IN_PAGE, this.options, secrets, {
      scope: 'openid',
      nonce: secrets.nonce,
      // Somebody with several Google accounts sees which one they are about to use.
      prompt: 'select_account',
    });
  }

  async identify(code: string, secrets: SignInSecrets): Promise<OutsidePerson> {
    const answer = await askService(this.options.fetch, TOKENS, {
      method: 'POST',
      headers: FORM,
      body: codeForm(this.options, code, secrets),
    });
    // The token came from Google itself over TLS, in answer to our secret. OpenID Connect (Core, 3.1.3.7)
    // takes that in place of checking the signature; what the token says is still checked.
    const [, payload = ''] = textOf(answer, 'id_token', MAX_ID_TOKEN).split('.');
    const claims = jsonObject(Buffer.from(payload, 'base64url'));
    if (claims === null) throw new Error('the id_token is not readable');
    if (!ISSUERS.includes(claims.iss)) throw new Error('the id_token has another issuer');
    if (claims.aud !== this.options.clientId) throw new Error('the id_token is for another client');
    if (claims.nonce !== secrets.nonce) throw new Error('the id_token is of another sign-in');
    if (typeof claims.exp !== 'number' || claims.exp * MS_PER_SECOND <= Date.now()) {
      throw new Error('the id_token is out of date');
    }
    return { subject: textOf(claims, 'sub', MAX_SUBJECT), names: [] };
  }
}
