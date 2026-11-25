export const check = {
  name: 'Check',
  summary: 'Whether the game loads the map and what is worth fixing.',
  previous: 'Previous',
  next: 'Next',
  previousTip: 'Previous problem (Shift + F8)',
  nextTip: 'Next problem (F8)',
  at: '{at} of {count}',
  listed: '{count} in the list',
  none: 'no problems',
  sections: {
    blocks: { title: 'Blocks play', note: 'The game will not load the map until you fix this.' },
    warning: {
      title: 'Worth checking',
      note: 'The game loads the map. If this is how it should be, mark the note as intended.',
    },
    todo: {
      title: 'To do before the first game',
      note: 'These are not errors, just the next steps of a new map.',
    },
    intended: { title: 'Intended', note: 'They do not count as notes. The mark is saved in the map.' },
  },
  stage: 'stage {stage}',
  intended: 'Intended',
  intendedAll: 'Intended (all)',
  intendedTip: 'It stays in the list, dimmed, and no longer counts as a note',
  intendedAllTip:
    'Marks all these notes at once. They stay in the list, dimmed, and no longer count as notes',
  unmark: 'Remove the mark',
  showEach: 'Show each ({count})',
  foldEach: 'Fold the list',
  clear: 'Nothing to fix. The map is ready to play.',
  notRunning:
    'Checking the map is still being built. Here it will list what keeps the game from loading the map and what is worth a look, and each row will lead to its fix.',
  trail: 'Check {at} of {count}',
  backToList: 'Back to the list',
  emptyList: 'The list of problems is empty.',
  notRunningWalk: 'Checking the map is still being built, so there is no list to walk.',
} as const;
