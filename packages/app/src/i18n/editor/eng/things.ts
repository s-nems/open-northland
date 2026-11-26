/** The words every thing tab of the Rules stage shares: its lists, a thing's form and its deletion. */
export const things = {
  add: 'Add',
  noRules: 'no rules',
  nameEmpty: 'The name cannot be empty.',
  delete: 'Delete',
  showUsers: 'Show these rules in the list ({count})',
  roles: { conditions: 'In conditions', actions: 'In actions' },
  computerSeat: 'player {seat}',
  computerLater: 'You change a computer’s plan in the Players stage, which is still being built.',
  deleting: {
    keep: 'Those lines keep an empty field: the map does not start until you fill it.',
    cancel: 'Cancel',
  },
} as const;
