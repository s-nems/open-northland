/** `one` for the count 1, `many` for every other; English has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

/** The "Groups" tab of the Rules stage: its groups by kind and a group's form. */
export const groups = {
  intro: {
    title: 'Groups',
    text: 'A group is named people, buildings, vehicles or animals the rules are about: a rule sends a group on, counts it or checks whether anyone of it lives. Pick a group from the list or add a new one.',
  },
  sections: {
    people: { title: 'People', none: 'The map has no groups of people yet.' },
    buildings: {
      title: 'Buildings',
      none: 'The map has no groups of buildings yet.',
    },
    vehicles: {
      title: 'Vehicles',
      none: 'The map has no groups of vehicles yet.',
    },
    animals: { title: 'Animals', none: 'The map has no groups of animals yet.' },
  },
  addMenu: {
    people: {
      name: 'Group of people',
      hint: 'Rules send them on, count them or check that they live.',
    },
    buildings: {
      name: 'Group of buildings',
      hint: 'Rules count them, add goods to them or check that they stand.',
    },
    vehicles: {
      name: 'Group of vehicles',
      hint: 'Rules send them on or check that they are there.',
    },
    animals: {
      name: 'Group of animals',
      hint: 'Rules count them or check that they live.',
    },
  },
  name: 'Group name',
  unnamed: 'Unnamed group',
  emptyAtStart: 'empty at the start, rules fill it',
  empty: 'empty at the start',
  about: 'Only the author sees the name: it is what the rules’ sentences call this group.',
  leads: {
    people:
      'The group holds the people placed on the map that you point out here, and those a rule with a "group" field creates. A rule sends them on, counts them or checks whether they live.',
    buildings:
      'The group holds the buildings placed on the map that you point out here, and those a rule with a "group" field builds. A rule counts them, adds goods to them or checks whether they stand.',
    vehicles:
      'The group holds the vehicles placed on the map that you point out here, and those a rule with a "group" field creates. A rule sends them on or checks whether they are there.',
    animals:
      'The group holds the animals placed on the map that you point out here, and those a rule with a "group" field creates. A rule counts them or checks whether they live.',
  },
  members: {
    people: counted('On the map: {count} person.', 'On the map: {count} people.'),
    buildings: counted('On the map: {count} building.', 'On the map: {count} buildings.'),
    vehicles: counted('On the map: {count} vehicle.', 'On the map: {count} vehicles.'),
    animals: counted('On the map: {count} animal.', 'On the map: {count} animals.'),
  },
  nobody: {
    people: 'Nobody on the map belongs to this group.',
    buildings: 'Nothing on the map belongs to this group.',
    vehicles: 'Nothing on the map belongs to this group.',
    animals: 'Nothing on the map belongs to this group.',
  },
  filled: 'Rules fill it.',
  pickNote: {
    people:
      'Click on the map those who belong to the group; clicking one of the group takes them out. Esc ends.',
    buildings:
      'Click on the map what belongs to the group; clicking something of the group takes it out. Esc ends.',
    vehicles:
      'Click on the map what belongs to the group; clicking something of the group takes it out. Esc ends.',
    animals:
      'Click on the map what belongs to the group; clicking something of the group takes it out. Esc ends.',
  },
  emptyGroup: 'Take everyone out of the group',
  emptied: 'Group {group} has nobody on the map any more.',
  sharedNumber: 'Group {other} carries no. {number} too: the game cannot tell them apart.',
  usedBy: 'Rules that use it',
  unused: 'No rule uses this group.',
  computer: 'A computer plan uses it too: {seats}.',
  deleting: {
    title: 'Delete group {name}?',
    confirm: 'Delete group',
    deleted: 'Deleted group {name}.',
    lines: counted('{count} line of the rules uses it.', '{count} lines of the rules use it.'),
    members: counted(
      '{count} member on the map is left without a group.',
      '{count} members on the map are left without a group.',
    ),
    views: counted(
      '{count} map view in the briefings shows this group: it goes with it.',
      '{count} map views in the briefings show this group: they go with it.',
    ),
    moves: counted(
      '{count} camera move in the briefings goes to this group: it goes with it.',
      '{count} camera moves in the briefings go to this group: they go with it.',
    ),
    computer: 'The computer plan ({seats}) loses this group.',
  },
} as const;
