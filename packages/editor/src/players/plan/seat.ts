import { ComputerModuleId } from '@open-northland/data';
import type { AreaId, ComputerSeat } from '@open-northland/data/map-format';
import { DEFAULT_PEOPLE } from './fields.js';

/** The two switches over a seat's whole computer: `AI_Disable` and `HAI_Disable`. */
export type PlanSwitch = 'allDisabled' | 'computerDisabled';

/** No cap on the people a seat breeds, which the format stores as an absent cap. */
const NO_CAP = 0;

/** `plan` with `which` on or off. */
export function setPlanSwitch(plan: ComputerSeat, which: PlanSwitch, on: boolean): ComputerSeat {
  return plan[which] === on ? plan : { ...plan, [which]: on };
}

/** `plan` with the computer running module `module` or leaving it to the plan; the switched-off
 *  modules stay in the order their type declares. */
export function setModuleRuns(plan: ComputerSeat, module: ComputerModuleId, runs: boolean): ComputerSeat {
  const off = new Set(plan.disabledModules);
  if (off.has(module) !== runs) return plan;
  if (runs) off.delete(module);
  else off.add(module);
  return { ...plan, disabledModules: ComputerModuleId.options.filter((each) => off.has(each)) };
}

/** `plan` breeding towards `people`; the game's default is the absent field. */
export function setPeopleGoal(plan: ComputerSeat, people: number): ComputerSeat {
  const { unitLimit: _, ...rest } = plan;
  return people === DEFAULT_PEOPLE ? rest : { ...rest, unitLimit: people };
}

/** `plan` breeding at most `cap` people; 0 is no cap, the absent field. */
export function setPeopleCap(plan: ComputerSeat, cap: number): ComputerSeat {
  const { maxUnitLimit: _, ...rest } = plan;
  return cap === NO_CAP ? rest : { ...rest, maxUnitLimit: cap };
}

/** `plan` sending its idle soldiers to area `area`; undefined leaves them to the seat's centre or to
 *  its computer's army, null is a post the author has not filled. */
export function setSoldiersPost(plan: ComputerSeat, area: AreaId | null | undefined): ComputerSeat {
  const { defaultPosition: _, ...rest } = plan;
  return area === undefined ? rest : { ...rest, defaultPosition: area };
}
