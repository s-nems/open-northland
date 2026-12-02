/**
 * The map-point distance between half-cell nodes `(ahx, ahy)` and `(bhx, bhy)` that a script's `range`
 * parameter and every guidepost range are measured in: one step per row, with a walk across rows
 * covering one column per two rows for free. Over an odd row span one further column step is free, in
 * the direction the destination row's parity picks: the odd row's quarter-column shift, so the region a
 * range selects is a hexagon symmetric about its centre.
 *
 * The six nodes this makes adjacent are the edges a unit walks (sim `nav/terrain/edges.ts`), each
 * counted as one step here where the walk prices them by world length. Original behavior: the
 * hexagon-direction distance every range test uses (`docs/formats/MISSIONS.md`, "Tokens and parameter
 * kinds"). Takes bare coordinates so a range scan allocates no node per test.
 */
export function hexDistanceBetween(ahx: number, ahy: number, bhx: number, bhy: number): number {
  const dx = bhx - ahx;
  const rows = Math.abs(bhy - ahy);
  // Integer coordinates: `& 1` is the row parity for negative rows too, and `>> 1` floors the
  // non-negative span, without `%`'s and `Math.floor`'s double paths.
  // The free column step of an odd row span lies east of an even destination row and west of an odd
  // one. Branch-free, as neither parity nor heading is predictable in a range scan: `toward` is `dx`
  // seen from the destination's free side, and the shift reads 1 exactly when it is positive.
  const toward = dx * (1 - ((bhy & 1) << 1));
  const columns = Math.abs(dx) - (rows & 1 & (-toward >>> 31));
  return rows + Math.max(0, columns - (rows >> 1));
}
