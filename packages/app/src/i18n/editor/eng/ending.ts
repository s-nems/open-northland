/** `one` for the count 1, `many` for every other; English has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

/** The select of „How the match ends” over the Rules tabs, its details and what it says when it writes. */
export const ending = {
  waiting: 'waiting for players',
  more: 'Details',
  less: 'Fold',
  noWin: 'No rule gives a win. The game loads the map all the same.',
  detail: {
    lastStanding:
      'The last player or the last team on the map wins. The game sees to this itself, so the editor writes nothing.',
    rivals: '{human} wins once these are out: {rivals}.',
    otherHumans: 'Only {human} wins. The other players a person controls count as rivals: {others}.',
    goodsRow:
      'Whoever first gathers {amount} × {good} wins. It is a row of the map’s goal table, not a rule.',
    goodsRule: '{human} wins on gathering {amount} × {good}.',
    peopleRow: 'Whoever first has {people} wins. It is a row of the map’s goal table, not a rule.',
    peopleRule: '{human} wins on having {people}.',
    timeWon: 'After {time} of play {human} wins.',
    timeLost: 'After {time} of play {human} loses, and every rule switches off.',
    ownRules: 'Your rules decide the outcome with the actions “wins” and “loses”.',
    written: 'The editor wrote this as an ordinary rule in the folder {folder}.',
    edited: 'You changed the rules in the folder {folder} after the editor wrote them.',
    editedRows: 'You changed the goal table rows that end the match after the editor wrote them.',
    waits:
      'Add the players first: one a person controls and a rival. The editor writes the rule “{choice}” once they are on the map.',
    openPlayers: 'Open the Players stage',
  },
  inhabitants: counted('{count} inhabitant', '{count} inhabitants'),
  soldiers: counted('{count} soldier', '{count} soldiers'),
  fields: {
    amount: 'How many',
    good: 'Of what',
    people: 'Whom',
    inhabitants: 'inhabitants',
    soldiers: 'soldiers',
    time: 'After',
    outcome: 'Then the player',
    won: 'wins',
    lost: 'loses',
  },
  ask: {
    title: 'What to do with the rules in the folder {folder}?',
    rowsTitle: 'What to do with the changed rows of the goal table?',
    text: 'The editor wrote them for how the match ends, and you changed them since. Keep them as your own rules, which stay and go on working beside the new ending, or delete them with the old ending. Undo (Ctrl + Z) brings everything back.',
    keep: 'Keep as my rules',
    remove: 'Delete these rules',
    cancel: 'Cancel',
  },
  removed: 'The folder {folder} went with the previous ending.',
  emptied: counted(
    '{count} line of another rule that named it is now empty.',
    '{count} lines of other rules that named it are now empty.',
  ),
  rowsRemoved: counted('{count} row left the goal table.', '{count} rows left the goal table.'),
  pending: 'The map has its players now, so the editor wrote the ending rule into the folder {folder}.',
  pendingAgain: 'The players on the map changed, so the editor wrote the ending rule again.',
} as const;
