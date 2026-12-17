import { plural } from '../plural.js';

/** The "Places" tab of the Rules stage: its points, areas and squares and a place's form. */
export const places = {
  intro: {
    title: 'Places',
    text: 'Points, areas and squares are named places of the map that rules point at. Pick one from the list or add a new one: you point it out on the map and name it.',
  },
  sections: {
    point: { title: 'Points', none: 'The map has no points yet.' },
    area: { title: 'Areas', none: 'The map has no areas yet.' },
    square: { title: 'Squares', none: 'The map has no squares yet.' },
  },
  addTips: {
    point: 'Click the point’s place on the map, then name it.',
    area: 'Click the area’s centre on the map and drag to set its range, then name it.',
    square: 'Click the square’s centre on the map and drag to set its half side, then name it.',
  },
  addMenu: {
    point: {
      name: 'Point',
      hint: 'One node: a rule places, sends or turns the view there.',
    },
    area: {
      name: 'Area',
      hint: 'A circle round a centre: a rule checks who stands in it, or uncovers it.',
    },
    square: {
      name: 'Square',
      hint: 'A square round a centre: a rule changes the weather in it.',
    },
  },
  unnamed: { point: 'Unnamed point', area: 'Unnamed area', square: 'Unnamed square' },
  usedIn: { one: 'in rule {rule}', more: 'in rule {rule} and others' },
  names: { point: 'Point name', area: 'Area name', square: 'Square name' },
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
  sizeTip:
    'From 0. A rule reaches the hexes no farther than the size; a computer plan’s condition and a tint reach a little less.',
  wholeMap: 'Whole map',
  wholeMapValue: 'whole map',
  wholeMapTip:
    'The place reaches every hex of the map wherever its centre lies. Switched off, it gets back the size it had.',
  centreOnly:
    'A range of 0 holds the centre hex alone in a rule, and nothing in a computer plan’s condition. Careful: "reveal area" reveals the whole map for such an area.',
  repick: 'Point out on the map again',
  seatNodes: {
    title: 'Places of the players',
    asPlace: 'where the place stands',
    at: '{x}, {y}',
    pick: 'Pick on the map',
    clear: 'As the place',
    banner: 'Pick the place of {seat} on the map',
    tip: 'Click where this player’s place stands. The other players’ stay where they are.',
  },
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
  follows: {
    label: 'Follows a group',
    none: 'stays where it is',
    on: 'The place is always where the member of this group longest on the map is. While nobody of it is on the map, an effect does nothing and a condition does not hold.',
    off: 'Pick a group to let the place move with it.',
    taken: 'A rule moves this place or a computer plan uses it, so it cannot follow a group.',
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
    lines: plural('{count} line of the rules uses it.', '{count} lines of the rules use it.'),
    computer: 'The computer plan ({seats}) loses this place: its field stays empty.',
  },
} as const;
