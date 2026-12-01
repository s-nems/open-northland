import { type LandscapeTypeTest, landscapeStandsAt } from '../../landscape/view.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';

const isConstructionSign: LandscapeTypeTest = (type) => type?.constructionSign === true;

/**
 * `IsAnyLandscapeOnPoint` and `IsLandscapePlayer10ConstructionSignOnPoint`: a standing object anchored on
 * the point, of the construction sign's graphic for the second. Original behavior: the sign goal reads
 * exactly that point, whoever laid the sign. Unknown on a map without a landscape catalog.
 */
export function landscapeOnPoint(
  pass: MissionPass,
  op: Extract<
    MissionGoalOp,
    { opcode: 'IsAnyLandscapeOnPoint' | 'IsLandscapePlayer10ConstructionSignOnPoint' }
  >,
): boolean | undefined {
  const terrain = pass.ctx.terrain;
  if (terrain?.landscapes === undefined) return undefined;
  const ofType = op.opcode === 'IsAnyLandscapeOnPoint' ? undefined : isConstructionSign;
  return landscapeStandsAt(pass.world, terrain, op.point.hx, op.point.hy, ofType);
}
