import type { PlayerFlag } from '@open-northland/net-protocol';
import { storedFlag } from '../../../../net/identity.js';
import { hasFlag } from './catalog.js';
import { guessFlag } from './guess.js';

/** The flag the player goes by: the stored choice, or a guess from the browser's languages until they make one. A
 *  stored choice of none stays none; a flag this build cannot draw is guessed. */
export function ownFlag(): PlayerFlag | undefined {
  const stored = storedFlag();
  if (stored === null) return undefined;
  return stored !== undefined && hasFlag(stored) ? stored : guessFlag(navigator.languages, hasFlag);
}
