import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { messages } from '@open-northland/i18n';
import type { RankedPool } from './picker.js';

/** The maps ranked games are played on now, as the accounts server names them, whether it takes matches or not. */
export async function rankedPool(
  api: Pick<RankedApi, 'config'> = new RankedApi(pageApi().client),
): Promise<RankedPool> {
  const { empty, failures } = messages().ranking;
  const answer = await api.config();
  if (!answer.ok)
    return {
      kind: 'none',
      why: answer.error.error === 'unreachable' ? failures.unreachable : failures.failed,
    };
  const { settings } = answer.value;
  if (settings === null) return { kind: 'none', why: empty.noSeason };
  return { kind: 'maps', ids: settings.pool.map(({ map }) => map) };
}
