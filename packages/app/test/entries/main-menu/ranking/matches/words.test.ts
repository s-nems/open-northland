import type { RankedMatch } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { endingSentence, endingShort } from '../../../../../src/entries/main-menu/ranking/matches/words.js';
import { MATCH } from '../server.js';

const copy = messages().ranking;
const { said } = copy.match;

/** Without the marks that keep a name of another script to itself. */
const plain = (text: string): string => text.replace(/[\u2068\u2069]/g, '');

it('tells every ending, naming who did it and never the claim of one in review', () => {
  const named = { winner: 'Ogar', loser: 'Astrid' };
  const without = { winner: null, ending: null } as const;
  const cases: readonly (readonly [Partial<RankedMatch>, string, string])[] = [
    [{ ending: 'resigned' }, copy.endings.resigned, said.resigned],
    [{ ending: 'left' }, copy.endings.left, said.left],
    [{ ending: 'absent' }, copy.endings.absent, said.absent],
    [{ ending: 'defeat' }, copy.endings.defeat, said.defeat],
    [{ ending: 'map' }, copy.endings.map, said.map],
    [{ ending: 'operator' }, copy.endings.operator, said.operator],
    [{ ending: null }, copy.endings.differed, said.differed],
    // The server names an ending this game does not know.
    [{ ending: undefined }, '', said.won],
    [{ ...without, state: 'running' }, copy.states.running, said.running],
    [{ ...without, state: 'review' }, copy.states.review, said.review],
    [{ ...without, state: 'aborted' }, copy.states.aborted, said.aborted],
    [{ ...without, state: 'voided' }, copy.states.voided, said.voided],
    [{ winner: null, state: 'noResult', ending: 'server' }, copy.states.noResult, said.serverStopped],
    [{ winner: null, state: 'noResult', ending: 'absent' }, copy.states.noResult, said.bothAbsent],
    [{ winner: null, state: 'noResult', ending: 'defeat' }, copy.states.noResult, said.nobody],
  ];
  for (const [change, short, sentence] of cases) {
    const match = { ...MATCH, ...change };
    expect([endingShort(match), plain(endingSentence(match))]).toEqual([
      short,
      formatMessage(sentence, named),
    ]);
  }
});
