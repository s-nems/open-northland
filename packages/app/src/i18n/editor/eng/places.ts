/** `one` for the count 1, `many` for every other; English has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

/** The "Places" tab of the Rules stage: its points, areas and squares and a place's form. */
export const places = {
  intro: {
    title: 'Places',
    text: 'Points, areas and squares are named places of the map that rules point at. Pick one from the list or add a new one: you point it out on the map and name it.',
  },
  sections: {
    point: { title: 'Points', label: 'Points of the map', none: 'The map has no points yet.' },
    area: { title: 'Areas', label: 'Areas of the map', none: 'The map has no areas yet.' },
    square: { title: 'Squares', label: 'Squares of the map', none: 'The map has no squares yet.' },
  },
  addTips: {
    point: 'Click the point’s place on the map, then name it.',
    area: 'Click the area’s centre on the map and drag to set its range, then name it.',
    square: 'Click the square’s centre on the map and drag to set its half side, then name it.',
  },
  unnamed: { point: 'Unnamed point', area: 'Unnamed area', square: 'Unnamed square' },
  names: { point: 'Point name', area: 'Area name', square: 'Square name' },
  where: {
    point: 'x {x}, y {y}',
    area: 'x {x}, y {y}, range {range}',
    square: 'x {x}, y {y}, half side {half}',
  },
  offMap: '{where}, off the map',
  about: 'Only the author sees the name: it is what the rules’ sentences call this place.',
  leads: {
    point:
      'A point is one node of the map. A rule puts people, buildings or chests there, sends people there or moves the player’s view there.',
    area: 'An area is a centre and a range: every hex no farther from the centre than the range, its edge included. A rule checks who stands in it, or reveals it.',
    square:
      'A square is a centre and a half side: that many nodes from the centre each way. A rule changes the weather in it.',
  },
  offMapWarning:
    'This place lies off the map, so the rules find nothing in it. Type its position or point it out on the map again.',
  sizes: { area: 'Range', square: 'Half side' },
  repick: 'Point out on the map again',
  repickBanners: {
    point: 'Point out the new place of point {name}',
    area: 'Point out the new centre of area {name}',
    square: 'Point out the new centre of square {name}',
  },
  repickTips: {
    point: 'Click the new place. The rules that use this point follow it.',
    area: 'Click the new centre, or drag from it to set the range too. The rules that use this area follow it.',
    square:
      'Click the new centre, or drag from it to set the half side too. The rules that use this square follow it.',
  },
  usedBy: 'Rules that use it',
  unused: {
    point: 'No rule uses this point.',
    area: 'No rule uses this area.',
    square: 'No rule uses this square.',
  },
  computer: 'A computer plan uses it too: {seats}.',
  deleting: {
    titles: { point: 'Delete point {name}?', area: 'Delete area {name}?', square: 'Delete square {name}?' },
    confirms: { point: 'Delete point', area: 'Delete area', square: 'Delete square' },
    deleted: {
      point: 'Deleted point {name}.',
      area: 'Deleted area {name}.',
      square: 'Deleted square {name}.',
    },
    lines: counted('{count} line of the rules uses it.', '{count} lines of the rules use it.'),
    computer: 'The computer plan ({seats}) loses this place: its field stays empty.',
  },
} as const;
