/** What the player picked of a map's options before the game: the value each counter starts at, by the
 *  counter's id in the map's script. Every client builds its world from the same choices, and the map
 *  itself says which it offers: a choice it does not offer changes nothing. */
export type MapOptionChoices = Readonly<Record<string, number>>;

/** The most options a map gives, the map format's own bound. */
export const MAX_MAP_OPTION_CHOICES = 16;
/** A counter of a map's main script: its own, or one it shares with its sub-maps. */
export const MAP_OPTION_COUNTER = /^(ct|sc)\d{1,9}$/;
const isInt32 = (value: unknown): value is number => typeof value === 'number' && (value | 0) === value;

/** Reads the choices another client or a save names; throws for a counter or a value no map could hold. */
export function parseMapOptionChoices(value: unknown, at: string): MapOptionChoices {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object`);
  const entries = Object.entries(value);
  if (entries.length > MAX_MAP_OPTION_CHOICES) throw new Error(`${at} holds too many options`);
  const choices: [string, number][] = [];
  for (const [counter, chosen] of entries) {
    if (!MAP_OPTION_COUNTER.test(counter))
      throw new Error(`${at}: ${JSON.stringify(counter)} is not a counter`);
    if (!isInt32(chosen)) throw new Error(`${at}.${counter} must be a 32-bit whole number`);
    choices.push([counter, chosen]);
  }
  return Object.fromEntries(choices);
}
