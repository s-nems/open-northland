export const first = {
  subtitle: { none: 'You have no map yet. Where do you start?', some: 'Where do you start?' },
  blank: {
    title: 'Blank map',
    text: 'You pick the kind, the size and the ground, and paint the rest your way.',
    players:
      'Before anyone can play it, a new map needs players and their starts: you add them in the "Players" stage.',
    start: 'Start from a blank map',
  },
  copy: {
    title: 'Copy of a game map',
    text: 'You open a finished map and change what you like. The original in the game stays untouched.',
    all: 'All game maps',
  },
  library: 'My maps ({count})',
  libraryTip: 'Your saved maps, with search and the bin',
  newMap: {
    title: 'New map',
    subtitle: 'You can change all of this later.',
    kind: 'Map kind',
    kinds: {
      skirmish: {
        name: 'Skirmish',
        note: 'Who plays which player is decided before the match starts. Whoever defeats every rival wins. You need no rules.',
      },
      scenario: {
        name: 'Scenario',
        note: 'A map with a story: it is known in advance which player the human plays. Briefings, goals and rules lead the game.',
      },
    },
    size: 'Size',
    sizes: { small: 'Small', medium: 'Medium', large: 'Large', custom: 'Own size' },
    cells: '{width} x {height} cells',
    customNote: '{least} to {most} cells a side',
    width: 'Width in cells',
    height: 'Height in cells',
    ground: 'Starting ground',
    groundTip: '{ground}: the whole map starts with this ground',
    name: 'Map name',
    cancel: 'Cancel',
    create: 'Create map',
    terrain: 'Starting terrain',
    terrains: {
      plain: { name: 'One ground', note: 'You pick the size and the ground below.' },
      picture: {
        name: 'Own picture',
        note: 'A plan from a paint program, stretched over the map’s size. The editor adds hills.',
      },
    },
    picture: {
      choose: 'Choose a picture…',
      chooseTip: 'A PCX or PNG picture from disk; you can also drop it on the preview',
      drop: 'Drop a PCX or PNG picture here',
      none: 'No picture chosen',
      hint: 'Paint with the colours of the legend. A picture of {least} to {most} pixels a side is stretched over the map size chosen above.',
      reading: 'Reading the picture…',
      picture: 'Picture',
      map: 'Map',
      size: 'Picture of {width} x {height} pixels',
      template: 'Download template',
      templateTip:
        'A PCX picture of {side} x {side} pixels: all meadow, with a palette of the legend colours, to paint in a paint program',
      templateFile: 'map-template.pcx',
      legend: 'Legend: colour and ground',
      colourTip: '{ground}: colour {hex}, number {index} in the template palette',
      strange:
        '{share} of the picture has colours outside the legend. Those cells get the ground "{ground}"; they are pink in the map preview.',
      strangeTip: 'A colour outside the legend: {hex}',
      refusals: {
        fileSize: 'This file has {size} MB, and a map picture may have at most {most} MB.',
        format: 'This is not a PCX or PNG picture.',
        pcxColours:
          'This PCX does not have 256 colours with a palette. Save it as an 8-bit picture (256 colours) or as PNG.',
        pcxLayout: 'This PCX cannot be read. Save it again or as PNG.',
        broken: 'This picture cannot be read: the file is damaged or incomplete.',
        side: 'The picture has {width} x {height} pixels, and it may have {least} to {most} pixels a side.',
        noLegendColour:
          'No pixel of this picture has a legend colour. Paint with the legend colours or the template palette.',
      },
    },
  },
  gameMaps: {
    title: 'Open a copy of a game map',
    subtitle: 'The copy goes to "My maps" under a new name. The game map does not change.',
    search: {
      placeholder: 'Search for a map…',
      label: 'Search the game maps',
      tip: 'Searches the map names, in each of their languages',
    },
    open: 'Open a copy',
    openTip: 'Opens a copy of the map "{name}"',
    campaign: 'campaign mission',
    players: { one: '{count} player', few: '{count} players', many: '{count} players' },
    none: 'Nothing matches this search.',
    unavailable: 'The list of game maps could not be read.',
    close: 'Close',
  },
  refused: {
    firstScreen: "The editor's first screen",
    title: 'The editor cannot make such a new map.',
    kind: 'The address names no map kind the editor knows.',
    ground: 'The address names a ground a new map cannot start with.',
    picture:
      'The picture this map was to be made from is no longer loaded, for example after the page was reloaded. Go back to the first screen and choose it again.',
  },
} as const;
