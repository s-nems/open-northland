/** A computer seat with a signal condition, a condition on it, and one attack. */
export function computerSeat(seat: number) {
  return {
    seat,
    switchedOff: ['roadBuild', 'guideBuild'],
    conditions: [
      { kind: 'signalRaised', signal: 'sg1', raised: true },
      { slot: 5, kind: 'combined', require: 'either', conditions: [4, 'always'] },
    ],
    tasks: [
      {
        kind: 'attack',
        weight: 1,
        condition: 5,
        area: 'a2',
        soldiers: { min: 5, max: 20 },
        rally: 'p1',
        orders: 'attack',
      },
    ],
  };
}
