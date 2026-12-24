import { OUTSIDE_LOGINS, type OutsideLogin } from '@open-northland/data';
import type { OutgoingFetch } from '../../http/outgoing.js';
import { DiscordProvider } from './discord.js';
import { GoogleProvider } from './google.js';
import type { ClientCredentials, OutsideProvider, ProviderOptions } from './provider.js';

const PROVIDERS: Readonly<Record<OutsideLogin, new (options: ProviderOptions) => OutsideProvider>> = {
  google: GoogleProvider,
  discord: DiscordProvider,
};

export interface OutsideLoginsConfig {
  /** The server's own address as browsers reach it, without a trailing slash. */
  readonly publicUrl: string;
  /** The services this server is registered with. */
  readonly clients: Readonly<Partial<Record<OutsideLogin, ClientCredentials>>>;
}

/** The services a deployment set up, none of them without a configuration. */
export function outsideProviders(
  config: OutsideLoginsConfig | null,
  fetch: OutgoingFetch,
): readonly OutsideProvider[] {
  if (config === null) return [];
  return OUTSIDE_LOGINS.flatMap((name) => {
    const client = config.clients[name];
    const redirectUri = `${config.publicUrl}/v1/auth/oauth/${name}/callback`;
    return client === undefined ? [] : [new PROVIDERS[name]({ ...client, redirectUri, fetch })];
  });
}
