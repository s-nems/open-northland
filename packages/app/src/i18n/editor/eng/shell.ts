export const shell = {
  title: 'Map editor',
  underConstruction: 'The editor is still being built. You cannot change maps here yet.',
  firstScreen: 'The first screen will appear here: a blank map or a copy of a game map.',
  mapUnavailable: 'The map "{map}" could not be opened.',
  mapUnavailableReason: 'The map is missing or damaged.',
  stages: 'Stages of work: {stages}',
  position: 'Position: {x}, {y} (hexes)',
  positionOffMap: 'Position: off the map',
  positionNone: 'Position: -',
  positionTip: "The cursor's position in hexes, as rules count them. One cell is two hexes.",
  loadingTip:
    'Move the map with the middle mouse button, or with Space and the left button. The wheel zooms in where the cursor is.',
} as const;
