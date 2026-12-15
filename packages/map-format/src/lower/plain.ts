/** `lane`'s values as a plain array, as `Array.from` gives them: copied by index into an array of the
 *  lane's length, where `Array.from` walks a typed lane through its iterator, several times slower over
 *  a million nodes. */
export function plainArray(lane: ArrayLike<number>): number[] {
  const out = new Array<number>(lane.length);
  for (let at = 0; at < lane.length; at++) out[at] = lane[at] as number;
  return out;
}
