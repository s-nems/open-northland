import type { ApiRequest } from '@open-northland/platform/api-request';
import { describe, expect, it } from 'vitest';
import { ApiClient } from '../../src/api/client.js';
import { RankedApi } from '../../src/api/ranked.js';

const PLAYER = '0123456789abcdef';

/** Ranked calls over a server that answers all of them with `status`, and what was asked of it. */
function calls(status: number, body?: unknown) {
  const asked: (ApiRequest & { readonly as: 'player' | 'anybody' })[] = [];
  const link = (as: 'player' | 'anybody') => async (request: ApiRequest) => {
    asked.push({ ...request, as });
    return body === undefined ? { status } : { status, body };
  };
  const api = new RankedApi(
    new ApiClient({ send: link('player'), read: link('anybody'), transport: async () => 'token' }),
  );
  return { api, asked };
}

describe('ranked calls', () => {
  it('ask for a ticket as the player signed in, and pass on why there is none', async () => {
    const refusal = { error: 'matchRunning', relay: 'ap' };
    const { api, asked } = calls(409, refusal);
    const request = { for: 'ranked', address: 'wss://eu.example', region: 'na' } as const;
    await expect(api.ticket(request)).resolves.toEqual({ ok: false, error: refusal });
    expect(asked).toEqual([{ method: 'POST', path: '/v1/ranked/tickets', body: request, as: 'player' }]);
  });

  it('ask as nobody, with only the filters that are set and names escaped', async () => {
    const { api, asked } = calls(200, { season: null, total: 0, offset: 0, rows: [] });
    await api.ladder({ q: 'Żółć & co', region: undefined, offset: 0 });
    expect(asked).toEqual([
      {
        method: 'GET',
        path: '/v1/ranked/ladder?q=%C5%BB%C3%B3%C5%82%C4%87+%26+co&offset=0',
        as: 'anybody',
      },
    ]);
  });

  it('send a report as the player signed in', async () => {
    const { api, asked } = calls(204);
    const report = { player: PLAYER, reason: 'abuse', note: '' } as const;
    await expect(api.report('a/b', report)).resolves.toEqual({ ok: true, value: undefined });
    expect(asked).toEqual([
      { method: 'POST', path: '/v1/ranked/matches/a%2Fb/report', body: report, as: 'player' },
    ]);
  });
});
