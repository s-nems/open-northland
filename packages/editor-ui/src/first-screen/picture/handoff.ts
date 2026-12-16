import type { GroundPlan } from '@open-northland/editor/terrain';

/** The ground of the last picture „Nowa mapa” took, kept in the page while the editor's entry swaps in
 *  for the new map; a reload or a navigation loses it. One at a time, so the page keeps one plan. */
let held: { readonly token: string; readonly plan: GroundPlan } | null = null;

/** Keeps `plan` for the new map's entry and returns the token its address names it by. */
export function holdPicturePlan(plan: GroundPlan): string {
  const token = crypto.randomUUID();
  held = { token, plan };
  return token;
}

/** The plan the address token `token` names, null where the page no longer holds it. */
export function heldPicturePlan(token: string): GroundPlan | null {
  return held?.token === token ? held.plan : null;
}
