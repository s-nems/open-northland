/** The words every thing tab of the Rules stage shares: its lists, a thing's form and its deletion. */
export const things = {
  search: 'Search',
  searchLabel: 'Search the list',
  searchTip:
    'Looks in the names and in what a row says under its name: where it lies, how many the map holds, its number.',
  add: 'Add',
  addTip: 'Choose what to add',
  noMatch: 'Nothing matches the search.',
  noRules: 'no rules',
  nameEmpty: 'The name cannot be empty.',
  delete: 'Delete',
  showUsers: 'Show in the list ({count})',
  explain: 'Explanation: {name}',
  explainThing: 'What is this?',
  perSeat: 'Each player has their own',
  perSeatTip:
    'Each player has one of their own. A rule repeated for players reads and changes the one of its player',
  perSeatOption: 'A counter whose start the player picks before the game is one for everybody',
  roles: { conditions: 'In conditions', actions: 'In actions' },
  deleting: {
    keep: 'Those lines keep an empty field: the map does not start until you fill it.',
    cancel: 'Cancel',
  },
} as const;
