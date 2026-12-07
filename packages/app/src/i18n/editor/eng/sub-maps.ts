import { plural } from '../plural.js';

/** Sub-maps: the switch on the top bar, their list on its tab of the rules, adding and deleting one. */
export const subMaps = {
  main: 'Main map',
  switchTip: 'This map has sub-maps. Choose here which one you edit.',
  menu: 'Maps to edit',
  scopeMain: 'main map',
  scopeSub: 'sub-map "{title}"',
  undone: 'Undone: {step} ({scope})',
  redone: 'Redone: {step} ({scope})',
  missing: 'This map has no sub-map the address names. The main map is open.',
  gone: 'The sub-map "{title}" is gone. The main map is open.',
  failed: 'That map did not open. You are still editing the one before.',
  ending:
    'The main map sets how the match ends. A sub-map hands the match back to it with the action "return to the main map".',
  room: 'A sub-map plays in single-player only: its main map holds the room settings.',
  emptyRules: 'A sub-map usually starts with a briefing and an objective.',
  list: {
    heading: 'Sub-maps',
    note: 'A map may hold other maps, a cave for example. A rule takes the player there with the action "travel to the sub-map". Sub-maps play in single-player only.',
    listLabel: 'Sub-maps',
    size: '{width} x {height} cells',
    none: 'This map has no sub-maps.',
    title: 'Name of the sub-map',
    description: 'Description of the sub-map',
    descriptionEmpty: 'No description. The mission book shows it when the sub-map opens no briefing.',
    edit: 'Edit',
    editTip: 'Opens this sub-map in the editor',
    shown: 'You are editing it now',
    remove: 'Delete',
    removeTip: 'Deletes the sub-map "{title}"',
    add: 'Add sub-map',
    full: 'The map already holds {count} sub-maps, as many as it can.',
    empty: 'A sub-map needs a name.',
    taken: 'Sub-map {number} already has this name.',
  },
  add: {
    title: 'New sub-map',
    subtitle:
      'A map of its own inside this one, a cave for example. A rule takes the player there with "travel to the sub-map".',
    name: 'Name of the sub-map',
    defaultName: 'Sub-map {number}',
    create: 'Add sub-map',
    done: 'Added the sub-map "{title}".',
    tooLarge:
      'The sub-map was not added: the map would be too large for the game to load (over {max} MiB). Remove another sub-map or make one of the maps smaller.',
  },
  remove: {
    title: 'Delete the sub-map "{title}"?',
    terrain: 'Its terrain of {width} x {height} cells goes, with everything on it.',
    lost: 'Also gone: {list}.',
    rules: plural('{count} rule', '{count} rules'),
    pages: plural('{count} briefing page', '{count} briefing pages'),
    texts: plural('{count} text', '{count} texts'),
    emptied: plural(
      '{count} rule of another map travels there: its field turns empty, to fill in.',
      '{count} rules of other maps travel there: their field turns empty, to fill in.',
    ),
    undo: 'You can undo this step.',
    confirm: 'Delete sub-map',
    cancel: 'Cancel',
    done: 'Deleted the sub-map "{title}".',
  },
  slot: {
    itself: 'A sub-map cannot travel to itself: the game would refuse the map.',
    loop: 'Rules of "{title}" already lead back here: the game would refuse such a loop.',
  },
} as const;
