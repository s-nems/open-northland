import { askService } from '../../http/outgoing.js';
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

const SIGN_IN_PAGE = 'https://discord.com/oauth2/authorize';
const TOKENS = 'https://discord.com/api/oauth2/token';
const PERSON = 'https://discord.com/api/v10/users/@me';
/** Discord turns away clients that do not name themselves in this form. */
const USER_AGENT = { 'user-agent': 'DiscordBot (https://opennorthland.org, 1)' } as const;
const MAX_TOKEN = 4096;
const SNOWFLAKE = /^\d{1,20}$/;

/** Sign-in with Discord, by OAuth 2. The scope `identify` shows the id and the names, not the e-mail
 *  address. */
export class DiscordProvider implements OutsideProvider {
  readonly name = 'discord';

  constructor(private readonly options: ProviderOptions) {}

  signInUrl(secrets: SignInSecrets): string {
    return signInAddress(SIGN_IN_PAGE, this.options, secrets, { scope: 'identify' });
  }

  async identify(code: string, secrets: SignInSecrets): Promise<OutsidePerson> {
    const answer = await askService(this.options.fetch, TOKENS, {
      method: 'POST',
      headers: { ...FORM, ...USER_AGENT },
      body: codeForm(this.options, code, secrets),
    });
    // Used for this one question and then forgotten.
    const token = textOf(answer, 'access_token', MAX_TOKEN);
    const person = await askService(this.options.fetch, PERSON, {
      method: 'GET',
      headers: { ...USER_AGENT, authorization: `Bearer ${token}` },
    });
    const { id } = person;
    if (typeof id !== 'string' || !SNOWFLAKE.test(id)) throw new Error('no usable id');
    const names = [person.global_name, person.username].filter((name) => typeof name === 'string');
    return { subject: id, names };
  }
}
