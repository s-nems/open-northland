import type { PlanVocabulary } from '@open-northland/editor/rules';

/** The sentences of a computer seat's plan (RULES.md section 6). */
export const planVocabulary = {
  conditions: {
    true: 'always',
    onTime: '{ticks} have passed since the map started',
    onTimer: 'first off for {delayTicks}, then in turn: on for {activeTicks}, off for {inactiveTicks}',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: '{delayTicks} have passed since {source} came true',
      deactivation: '{delayTicks} have passed since {source} stopped being true',
    },
    onDiplomacyChange: 'player {from} has a {stance} attitude toward player {to}',
    onCreatureInRange: {
      seat: 'someone of player {player} is in area {area}',
      any: '{player} has someone in area {area}',
    },
    onHouseInRange: {
      seat: 'player {player} has in area {area}: {houseType}',
      any: '{player} has in area {area}: {houseType}',
    },
    onPlayerSeen: 'player {seer} has met player {seen}',
    onPlayerDead: 'player {player} is out',
    onNumberOfSoldiers: 'player {player} has soldiers: at least {count}',
    onExternal: 'the rules have sent this player signal {signal}',
  },
  tasks: {
    defend: '{condition}: defend area {area} with {min} to {max} soldiers, weight {priority}',
    attack:
      '{condition}: attack area {area} with {min} to {max} soldiers, weight {priority}, gather at point {rally}, stance: {soldierStance}',
    createCreatures:
      '{condition}: this player gets {count} × {job} at point {point}[, tribe: {tribe}][, group: {group}]',
    changeDiplomacy: '{condition}: attitude toward player {player}: {stance}, once',
    selfDestroyPlayer: '{condition}: this player lets all its people go, once',
  },
  flags: {
    sticky: ', and stays true once it was',
    enemiesOnly: ' (enemies only)',
    soldiersOnly: ' (soldiers only)',
    finishedOnly: ' (no construction sites)',
    raised: ' (sent at the start)',
    once: ', once',
  },
  modes: {
    all: 'all of these are true',
    any: 'one of these is true',
    not: 'this is not true',
    either: 'exactly one of these two is true',
    never: 'never (a way of joining the game does not know)',
  },
  when: {
    lasting: 'while {condition}',
    once: 'when {condition}',
    alwaysLasting: 'through the whole match',
    alwaysOnce: 'at once',
    never: 'never',
  },
  values: {
    condition: 'condition {number}',
    always: 'always',
    never: 'never',
    missingCondition: 'a condition the plan does not have',
    anyPlayer: 'another player',
    anyHouse: 'any building',
    noSignal: 'no signal',
    stanceNone: 'no stance',
    stanceFlee: 'Flee',
  },
} satisfies PlanVocabulary;
