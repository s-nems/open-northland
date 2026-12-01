/** A computer seat with a signal condition, a condition on it, and one attack. */
export function computerSeat(seat: number) {
  return {
    seat,
    allDisabled: false,
    computerDisabled: false,
    disabledModules: ['roadBuild', 'guideBuild'],
    conditions: [
      { kind: 'onExternal', signal: 'sg1', raised: true },
      { slot: 5, kind: 'onConditions', sticky: false, mode: 'either', slots: [4, 'always'] },
    ],
    tasks: [
      {
        kind: 'attack',
        weight: 1,
        condition: 5,
        area: 'a2',
        min: 5,
        max: 20,
        rally: 'p1',
        stance: 'attack',
      },
    ],
    unparsed: [],
  };
}
