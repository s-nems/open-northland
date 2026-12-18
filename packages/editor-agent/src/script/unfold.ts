import { pacesRepeats, pausable, withPause } from '@open-northland/editor/rules';
import { ConditionLine, MAX_LIST_ENTRIES, type Rule } from '@open-northland/map-format';
import { type AgentRepeat, type AgentRule, foldedRepeat } from './agent-rule.js';

/**
 * Why a stored rule reads back with another `repeat` than written. `pauseAlone`: a pause with no other
 * condition is the interval. `defaultPause`: a rule whose every condition must hold came to repeat
 * without a time and got the editor's default pause. `timeReadAsPacing`: under `repeat: true` the rule's
 * own first or last `timePassed` reads as its interval or pause.
 */
export type ReadBackCode = 'pauseAlone' | 'defaultPause' | 'timeReadAsPacing';

export interface ReadBack {
  readonly code: ReadBackCode;
  /** The `repeat` the agent reads back. */
  readonly repeat: AgentRepeat;
  readonly message: string;
}

/**
 * Why a rule cannot be stored as written. `pacingNeedsAll`: a time paces a repeating rule only where
 * every condition must hold. `everyEndsOnTime`: the last condition, a `timePassed`, would read as the
 * pause and the interval as a plain condition. `invalidSeconds`: the time is no `timePassed` value.
 * `conditionsFull`: the time does not fit the list.
 */
export type UnfoldRefusalCode = 'pacingNeedsAll' | 'everyEndsOnTime' | 'invalidSeconds' | 'conditionsFull';

export interface UnfoldRefusal {
  readonly code: UnfoldRefusalCode;
  readonly message: string;
}

export type Unfolded =
  | { readonly ok: true; readonly rule: Rule; readonly readBack: ReadBack | null }
  | { readonly ok: false; readonly refusal: UnfoldRefusal };

/** A rule as the agent writes it; the caller places it in its folder. */
export type WrittenRule = Omit<AgentRule, 'folder'>;

type PacedRepeat = Exclude<AgentRepeat, boolean>;

/** The rule as stored: the format's field order, each flag present only when true. */
function stored(agent: WrittenRule, conditions: readonly ConditionLine[], repeats: boolean): Rule {
  return {
    id: agent.id,
    ...(agent.label === undefined ? {} : { label: agent.label }),
    ...(agent.seats === undefined ? {} : { seats: [...agent.seats] }),
    ...(agent.active ? { active: true } : {}),
    ...(agent.visible ? { visible: true } : {}),
    ...(agent.objective === undefined ? {} : { objective: agent.objective }),
    ...(agent.objectiveCounter === undefined ? {} : { objectiveCounter: agent.objectiveCounter }),
    ...(agent.objectiveCountdown === undefined ? {} : { objectiveCountdown: agent.objectiveCountdown }),
    ...(agent.objectiveSeat === undefined ? {} : { objectiveSeat: agent.objectiveSeat }),
    require: agent.require,
    conditions: [...conditions],
    actions: [...agent.actions],
    ...(repeats ? { repeat: true } : {}),
    ...(agent.skip ? { skip: true } : {}),
  };
}

const refused = (code: UnfoldRefusalCode, message: string): Unfolded => ({
  ok: false,
  refusal: { code, message },
});

const readBack = (rule: Rule, code: ReadBackCode, repeat: AgentRepeat, message: string): Unfolded => ({
  ok: true,
  rule,
  readBack: { code, repeat, message },
});

const shown = (repeat: AgentRepeat): string => JSON.stringify(repeat);

const NO_ROOM = `A rule holds at most ${MAX_LIST_ENTRIES} conditions, the time that paces it included.`;

/** Whether `rule` repeats where every condition must hold and none is a time or a press, so nothing
 *  paces it. */
const unpaced = (rule: Rule): boolean => pausable(rule) && !pacesRepeats(rule.conditions);

/** `repeat: true`: the conditions as written, plus the editor's default pause where a rule comes to be
 *  {@link unpaced}; one that was already stays so. */
function repeating(agent: WrittenRule, previous: Rule | null): Unfolded {
  const rule = stored(agent, agent.conditions, true);
  const paused = unpaced(rule) && !(previous !== null && unpaced(previous));
  if (paused && rule.conditions.length >= MAX_LIST_ENTRIES) return refused('conditionsFull', NO_ROOM);
  const written = paused ? withPause(rule) : rule;
  const read = foldedRepeat(written).repeat;
  if (typeof read === 'boolean') return { ok: true, rule: written, readBack: null };
  if (paused) {
    const message = `A repeating rule whose every condition must hold gets the default pause: it reads back as repeat ${shown(read)}. Write {"every": s} or {"pause": s} to pace it otherwise.`;
    return readBack(written, 'defaultPause', read, message);
  }
  const [position, role] = 'every' in read ? (['first', 'interval'] as const) : (['last', 'pause'] as const);
  const message = `Its ${position} condition, a timePassed, reads as the ${role}: it reads back as repeat ${shown(read)}.`;
  return readBack(written, 'timeReadAsPacing', read, message);
}

/** `repeat` every or pause so many seconds: the `timePassed` first as the interval or last as the pause. */
function paced(agent: WrittenRule, repeat: PacedRepeat): Unfolded {
  const every = 'every' in repeat;
  const time = ConditionLine.safeParse({ kind: 'timePassed', seconds: every ? repeat.every : repeat.pause });
  if (!time.success)
    return refused('invalidSeconds', `${shown(repeat)}: the seconds must be a value timePassed takes.`);
  const { conditions } = agent;
  if (conditions.length >= MAX_LIST_ENTRIES) return refused('conditionsFull', NO_ROOM);
  const rule = stored(agent, every ? [time.data, ...conditions] : [...conditions, time.data], true);
  const read = foldedRepeat(rule).repeat;
  if (typeof read === 'boolean') {
    const message = `${shown(repeat)} paces a rule only where every condition must hold: set require to "all", or write repeat true and keep the time as a condition.`;
    return refused('pacingNeedsAll', message);
  }
  const readsEvery = 'every' in read;
  if (readsEvery === every) return { ok: true, rule, readBack: null };
  if (readsEvery) {
    const message = `A pause with no other condition is the interval: it reads back as repeat ${shown(read)}.`;
    return readBack(rule, 'pauseAlone', read, message);
  }
  const message = `The last condition is a timePassed, which a repeating rule reads as its pause, so the interval would read as a plain condition. Move it before another condition, or write {"pause": s}.`;
  return refused('everyEndsOnTime', message);
}

/**
 * The stored rule `agent` stands for, its `timePassed` placed so the editor reads the `repeat` written;
 * `previous` is the rule it replaces, null for a new one. Conditions keep their order. Where the rule
 * reads back otherwise the answer says how; where none would read as written it is refused.
 */
export function unfoldRule(agent: WrittenRule, previous: Rule | null): Unfolded {
  const { repeat } = agent;
  if (repeat === false) return { ok: true, rule: stored(agent, agent.conditions, false), readBack: null };
  if (repeat === true) return repeating(agent, previous);
  return paced(agent, repeat);
}
