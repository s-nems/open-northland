const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** The words of „Porównanie startów” in the Gracze stage. */
export const compareWords = {
  open: 'Compare starts',
  title: 'Compare starts',
  subtitle: 'What each player starts with, and what lies within {radius} hexes of its start.',
  back: 'Back to the player list',
  radius: 'Neighbourhood radius in hexes',
  rest: 'Seats no person can take',
  empty: 'There are no players to compare yet.',
  player: 'Player',
  columns: {
    people: 'People',
    buildings: 'Buildings',
    goods: 'Stock',
    room: 'Room to build',
    trees: 'Trees',
    stone: 'Stone',
    deposits: 'Deposits',
    fish: 'Fish',
    rival: 'To the nearest rival',
  },
  tips: {
    people: 'Every person the player has on the map.',
    buildings: 'Every building the player has on the map, the headquarters among them.',
    goods:
      'The goods in the start’s buildings, carts and ships; for a player without headquarters, in all of its buildings, carts and ships.',
    room: 'The ground round the start a building can stand on now. Trees, rocks and buildings take it.',
    trees:
      'Trees round the start that a woodcutter fells for wood. Bushes, mushrooms, herbs and wheat do not count.',
    stone: 'How much stone the rocks round the start give.',
    deposits:
      'How much iron, gold and clay the deposits round the start hold. Each good is compared apart: the sign says which one a player has least of or none of.',
    fish: 'How many fish the shoals round the start hold.',
    rival:
      'Steps on foot to the nearest rival, round water and whatever stands in the way. A rival is an enemy (to its headquarters, or without one to its nearest building or person) or a neutral player with headquarters (to them); never an ally.',
  },
  room: forms('{count} cell', '{count} cells', '{count} cells'),
  hexes: forms('{count} hex', '{count} hexes', '{count} hexes'),
  rival: 'to {player}',
  noRival: 'no rival',
  noRoute: 'no way on foot',
  straight: '{hexes} in a straight line to {player}',
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: none',
  goodLowest: '{good}: least',
  lowest: 'least',
  nearest: 'nearest',
  closed: 'Closed: not in the match.',
  noStart: 'No start position.',
  place: 'Place start',
  pick: 'Show this start on the map',
  position: '{hx}, {hy}',
  unitsPosition: 'start without headquarters, {hx}, {hy}',
  note: 'The warning sign marks the lowest value of a column only where it is below {share} of the column’s middle value (half the players have more, half less). Only the seats a person can take are compared; the rest get figures without signs, and where no person can take any seat, every seat is compared. A rival is an enemy, or a neutral player with headquarters, one with no stored relation included; never an ally. It is advice, not an error: an uneven map may be meant.',
} as const;
