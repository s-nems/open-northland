export const play = {
  label: 'Play',
  tip: 'Checks the map, saves it once you confirm and starts an ordinary game on it (F5)',
  refused: {
    title: 'This map cannot be played yet',
    count: {
      one: 'The game will not load this map: {count} problem.',
      few: 'The game will not load this map: {count} problems.',
      many: 'The game will not load this map: {count} problems.',
    },
    more: {
      one: 'And {count} more problem.',
      few: 'And {count} more problems.',
      many: 'And {count} more problems.',
    },
    note: 'Warnings and a missing map description do not stop the game.',
    cancel: 'Cancel',
    openCheck: 'Open Check',
  },
  returned: 'The map is as it was saved before the game. The undo history starts anew.',
  start: {
    title: 'Play this map',
    body: 'The editor saves the map and opens the ordinary game start: you choose the players and the match settings as on any map. It is the same game, with no test mode.',
    copy: 'This copy goes into "My maps" as "{name}". The game\'s map stays as it is.',
    human: 'In this scenario you play as "{name}" (player {seat}, Player {lobby} in the lobby).',
    back: 'To come back, press Esc in the game and choose "Back to the editor" in the game menu. The editor opens on the same stage.',
    cancel: 'Cancel',
    confirm: 'Save and play',
  },
} as const;
