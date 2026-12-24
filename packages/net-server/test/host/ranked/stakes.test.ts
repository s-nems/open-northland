import type { OfficialStakesAnswer } from '@open-northland/net-protocol';
import { expect, it } from 'vitest';
import type { ApiAnswer } from '../../../src/host/ranked/api-client.js';
import { Stakes } from '../../../src/host/ranked/stakes.js';

it('tells only the newest answer of a room whose points moved while it was asked about', async () => {
  const waiting: ((answer: ApiAnswer<OfficialStakesAnswer>) => void)[] = [];
  const told: number[] = [];
  const stakes = new Stakes(
    {
      ask: <T>() =>
        new Promise<ApiAnswer<T>>((resolve) => {
          waiting.push(resolve as (answer: ApiAnswer<unknown>) => void);
        }),
    },
    ({ standings }) => told.push(standings.ania?.rating ?? 0),
    () => undefined,
  );
  const answer = async (index: number, rating: number): Promise<void> => {
    const standings = { ania: { rating, games: 1, won: 1, lost: 0, earlyExits: 0 } };
    waiting[index]?.({ ok: true, body: { stakes: null, standings } });
    await new Promise((resolve) => setImmediate(resolve));
  };
  stakes.ask(['ania', 'bjorn']);
  stakes.poll(0);
  stakes.ask(['bjorn', 'ania']);
  stakes.poll(1);
  expect(waiting).toHaveLength(2);
  await answer(1, 1600);
  await answer(0, 1500);
  expect(told).toEqual([1600]);
  stakes.ask(['ania', 'bjorn']);
  stakes.poll(2);
  await answer(2, 1700);
  expect(told).toEqual([1600, 1700]);
});
