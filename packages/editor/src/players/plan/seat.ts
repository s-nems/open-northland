import { type AreaId, type ComputerSeat, ComputerSwitch } from '@open-northland/data/map-format';
import { DEFAULT_PEOPLE } from './fields.js';

/** The two switches over a seat's whole computer: `AI_Disable` and `HAI_Disable`. */
export type PlanSwitch = 'disabled' | 'planOnly';

/** No cap on the people a seat breeds, which the format stores as an absent cap. */
const NO_CAP = 0;

/** `plan` with `which` set or not; a switch that is off is the absent field. */
export function setPlanSwitch(plan: ComputerSeat, which: PlanSwitch, on: boolean): ComputerSeat {
  if ((plan[which] === true) === on) return plan;
  const { [which]: _, ...rest } = plan;
  return on ? { ...plan, [which]: true } : rest;
}

/** `plan` with the computer running part `module` or leaving it to the plan; the switched-off parts
 *  stay in the order their type declares, and none is the absent field. */
export function setModuleRuns(plan: ComputerSeat, module: ComputerSwitch, runs: boolean): ComputerSeat {
  const off = new Set(plan.switchedOff);
  if (off.has(module) !== runs) return plan;
  if (runs) off.delete(module);
  else off.add(module);
  const { switchedOff: _, ...rest } = plan;
  return off.size === 0
    ? rest
    : { ...plan, switchedOff: ComputerSwitch.options.filter((each) => off.has(each)) };
}

type Civilians = NonNullable<ComputerSeat['civilians']>;

/** `plan` with its civilians' limits as `limits`; one that holds neither is the absent field. */
function withCivilians(plan: ComputerSeat, limits: Civilians): ComputerSeat {
  const { civilians: _, ...rest } = plan;
  return limits.target === undefined && limits.cap === undefined ? rest : { ...plan, civilians: limits };
}

/** `plan` breeding towards `people`; the format's default is the absent field. */
export function setPeopleGoal(plan: ComputerSeat, people: number): ComputerSeat {
  const { target: _, ...rest } = plan.civilians ?? {};
  return withCivilians(plan, people === DEFAULT_PEOPLE ? rest : { ...rest, target: people });
}

/** `plan` breeding at most `cap` people; 0 is no cap, the absent field. */
export function setPeopleCap(plan: ComputerSeat, cap: number): ComputerSeat {
  const { cap: _, ...rest } = plan.civilians ?? {};
  return withCivilians(plan, cap === NO_CAP ? rest : { ...rest, cap });
}

/** `plan` sending its idle soldiers to area `area`; undefined leaves them to the seat's centre or to
 *  its computer's army, null is a post the author has not filled. */
export function setSoldiersPost(plan: ComputerSeat, area: AreaId | null | undefined): ComputerSeat {
  const { idleArea: _, ...rest } = plan;
  return area === undefined ? rest : { ...rest, idleArea: area };
}
