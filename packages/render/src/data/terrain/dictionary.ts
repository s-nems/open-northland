/**
 * The names `current` gained at its end since `known` was taken, appended to `known`. A map's name
 * dictionaries only grow while it is edited: one that lost or changed a name `known` holds throws, since
 * the lane indices drawn from it no longer mean what they did.
 */
export function appendedNames(known: string[], current: readonly string[]): readonly string[] {
  for (let i = 0; i < known.length; i++) {
    if (current[i] !== known[i]) throw new Error(`A terrain dictionary lost or changed its name ${i}`);
  }
  const added = current.slice(known.length);
  known.push(...added);
  return added;
}
