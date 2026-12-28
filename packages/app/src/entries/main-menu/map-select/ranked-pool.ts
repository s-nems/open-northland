import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';

/** The ids of the maps ranked games are played on now, as the accounts server names them; null when it does not
 *  answer. */
export async function rankedPool(): Promise<readonly string[] | null> {
  const answer = await new RankedApi(pageApi().client).config();
  return answer.ok ? (answer.value.settings?.pool.map(({ map }) => map) ?? []) : null;
}
