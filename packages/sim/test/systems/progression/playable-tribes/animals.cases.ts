import { describe, expect, it } from 'vitest';
import { isAnimalTribe } from '../../../../src/systems/index.js';
import { tribeContent } from './support.js';

describe('isAnimalTribe', () => {
  it('is true for a tribe with an animaltypes record and false for a civilization', () => {
    const content = tribeContent();
    expect(isAnimalTribe(content, 9)).toBe(true); // wolves - a passive animaltypes record
    expect(isAnimalTribe(content, 8)).toBe(true); // bears - an aggressive animaltypes record
    expect(isAnimalTribe(content, 1)).toBe(false); // viking - a civilization
    expect(isAnimalTribe(content, 2)).toBe(false); // frank - a civilization
  });

  it('is false for a MONSTER tribe - recorded, no tech graph, but no animaltypes record either', () => {
    // The werewolf (6) is the source's own third state: `logicdefines.inc` declares it
    // `TRIBE_TYPE_HUMAN_WEREWOLF` and `animaltypes.ini` gives it no record, yet it carries no tech
    // graph. An empty `jobEnables` must therefore not be read as wildlife.
    const content = tribeContent();
    expect(isAnimalTribe(content, 6)).toBe(false);
  });
});

// The last two unconsumed animaltypes fields - `warrantable` (livestock-ownership) and `ignorehouses`
// (pathing-through-buildings) - now each have a read view, closing the animal-record consumer coverage
// (every extracted animaltypes.ini field is now surfaced to the sim). Both are the same boolean-flag
// pattern as animalCannotBeAttacked, read straight off the record (false when absent).
