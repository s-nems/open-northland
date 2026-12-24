import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RelayClientView } from '@open-northland/net-client';

export interface HallAccountDeps {
  readonly account: Pick<PlayerAccount, 'name' | 'signedIn' | 'subscribe'>;
  readonly api: Pick<RankedApi, 'ticket'>;
  /** The connection while its player is in the hall, else null. */
  readonly hall: () => {
    /** The address this page is connected to. */
    readonly url: string;
    readonly client: Pick<RelayClientView, 'nick' | 'officialRelay' | 'proveAccount'>;
  } | null;
}

/**
 * Proves to an official relay that the player's nick is the name of the player's own account. What is said
 * under it in the hall then follows the account to a new name and loses the name with the account. The player
 * sees nothing of it: without a ticket the nick is one like any other.
 */
export function hallAccount({ account, api, hall }: HallAccountDeps) {
  let asking: object | null = null;
  async function prove(): Promise<void> {
    const at = hall();
    if (at === null || at.client.officialRelay === null || account.name !== at.client.nick) return;
    if (asking === at.client) return;
    asking = at.client;
    const known = await account.signedIn();
    const asked = known.ok && known.value !== null ? await api.ticket({ address: at.url }) : null;
    if (asking === at.client) asking = null;
    if (asked?.ok === true && hall()?.client === at.client) at.client.proveAccount(asked.value.ticket);
  }
  const stop = account.subscribe(() => void prove());
  return {
    /** The player came into the hall, or goes by another nick there. */
    prove(): void {
      void prove();
    },
    dispose: stop,
  };
}
