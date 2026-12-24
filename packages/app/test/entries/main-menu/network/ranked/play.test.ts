import { expect, it } from 'vitest';
import { rankedStatus } from '../../../../../src/entries/main-menu/network/ranked/play.js';

const official = (offersRanked: boolean) => ({ officialRelay: 'eu', offersRanked });
const told = (open: boolean) => ({ kind: 'told', open }) as const;

it('says why there are no ranked games: closed, out of reach, or not on this server', () => {
  expect(rankedStatus(official(true), told(true))).toBe('open');
  expect(rankedStatus(official(false), told(false))).toBe('closed');
  // The accounts server answers this page and not the relay, which then takes no ranked room either.
  expect(rankedStatus(official(false), told(true))).toBe('unreachable');
  expect(rankedStatus(official(true), { kind: 'silent' })).toBe('unreachable');
  expect(rankedStatus({ officialRelay: null, offersRanked: false }, told(true))).toBe('notHere');
  expect(rankedStatus(official(false), { kind: 'asking' })).toBe('asking');
});
