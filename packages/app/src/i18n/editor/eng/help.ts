export const help = {
  pagesLabel: 'Help pages',
  pages: { controls: 'Mouse and keys', stages: 'Stages', maps: 'Maps and play', rules: 'How rules run' },
  mouse: 'Mouse',
  keys: 'Keys',
  note: 'The bar at the bottom always says what the mouse does now.',
  rows: {
    left: { keys: 'Left button', does: "uses the stage's tool: paints, places, selects, points" },
    place: {
      keys: 'Click with "Place" singly',
      does: 'places the object shown under the cursor exactly there; where it cannot, says why at the cursor and after the click',
    },
    cancel: {
      keys: 'Right button, Esc',
      does: 'cancels what is going on: a brush stroke (it leaves no undo step), a paste, a move, pointing at the map; with nothing going on, puts the tool down and goes back to the pointer',
    },
    drag: {
      keys: 'Middle button + drag, Space + drag',
      does: 'moves the view by grabbing the map: the point under the cursor stays under it',
    },
    edge: {
      keys: 'Cursor at a screen edge',
      does: "moves the view as in the game, by the game's edge scrolling setting",
    },
    wheel: {
      keys: 'Wheel, two fingers on a touchpad',
      does: 'zooms in and out where the cursor is, from {least}% to {most}%',
    },
    selectDrag: {
      keys: 'Drag',
      does: 'with the pointer in Objects and "Select" in Terrain, from an empty spot selects a rectangle; a drag of selected objects moves them',
    },
    shiftClick: {
      keys: 'Shift + click, Shift + drag',
      does: 'adds an object or a rectangle to the selection on Objects; Shift + click on a selected object takes it out',
    },
    jump: {
      keys: 'Click on an object',
      does: 'on Players, Rules, Texts and Check, and on Terrain with the pointer, opens Objects with that object selected',
    },
    pick: {
      keys: 'Alt + click',
      does: 'takes from the map what the tool paints with: a ground, a height, a tint or a kind of object',
    },
    minimap: { keys: 'Click on the minimap, drag on it', does: 'moves the view there' },
    undo: { keys: 'Ctrl + Z, Ctrl + Shift + Z, Ctrl + Y', does: 'undo, redo (Cmd on a Mac)' },
    save: { keys: 'Ctrl + S', does: 'saves the map at once' },
    clipboard: {
      keys: 'Ctrl + C, Ctrl + X, Ctrl + V',
      does: 'on Terrain: copy, cut and paste the part of the map chosen with "Select"; on Objects: copy and paste the selected objects. The clipboard stays when another map opens',
    },
    remove: { keys: 'Delete, Backspace', does: 'removes the selected objects (Objects)' },
    brush: { keys: '[, ]', does: 'smaller and larger brush (Terrain, Objects)' },
    letters: { keys: 'Letters', does: "choose the stage's tools: each tool's tooltip gives its letter" },
    pointer: {
      keys: 'Q',
      does: 'the pointer, the plain cursor (Terrain, Objects)',
    },
    placing: {
      keys: 'P, B',
      does: '"Place" in Objects: singly or with the brush',
    },
    variant: {
      keys: 'R, Shift + R',
      does: 'next and previous variant of the object placed singly',
    },
    arrows: {
      keys: 'Arrows',
      does: 'always move the view, whatever keys the game binds for it. Only a row of tabs you reached with Tab walks its tabs with them',
    },
    zoom: {
      keys: 'Ctrl + plus, Ctrl + minus, Ctrl + 0',
      does: 'zoom in, zoom out, back to 100%. Zooming with the keys always stops at 100% on the way',
    },
    flat: { keys: 'V', does: 'the flat view "Ground kinds"' },
    pane: {
      keys: 'M',
      does: 'show or hide the map in the wide layout: in Rules, in Texts and files and beside the tables of Players',
    },
    help: { keys: 'F1', does: 'this help' },
    play: {
      keys: 'F5',
      does: 'Play: checks the map and opens the dialog "Play this map". Only "Save and play" saves the map',
    },
    problems: { keys: 'F8, Shift + F8', does: 'next and previous problem in the Check list' },
    escape: {
      keys: 'Esc',
      does: 'undoes one thing a press, the nearest first: closes a window or the menu, cancels a stroke or a drag, puts the tool down for the pointer, clears the selection; with none of that going on, opens the editor menu. It never leaves the editor',
    },
  },
  stagesIntro:
    'A map is made in six stages, in the order of the tabs. The mark on a tab says whether the stage has notes or blocks play.',
  stages: {
    terrain:
      'Paint ground, water, tints and roads. "Raise", "Lower", "Smooth" and "Set height" shape the land, and "Weather area" draws the weather the map starts with; "Roughen" raises and lowers the land by a pattern you see and change: the pattern fixes the shape, and every stroke adds it once more. Shores and the edges between grounds form on their own; "Fix a cell" changes them by hand in one cell. "Select" takes a rectangle of the map: copy, cut, move (D) and paste it, also mirrored left to right (X) or top to bottom (Y), turned by 180° (O) or by 90° (Shift + O). A quarter turn stretches the shape, since the map\'s grid is not square, and walls and roads along a slant break into pieces: the panel says so before the paste. A copied region stays when you open another map in the same window, so you can paste it there too; its units, walls and gates go to the players of the same numbers. "Size" on the bottom bar changes the size of the map. Under the buttons of "Select" you fill the selection with one ground or one height, and "Replace ground…" swaps one ground for another in the selection or, without one, on the whole map.',
    objects:
      '"Place" places objects two ways. Singly (P), the object shown under the cursor stands exactly where you click; R changes its variant, a tree\'s picture for one. With the brush (B), one stroke scatters objects the way they grow in nature. Until you choose a way yourself, a kind places singly and a mix, as "Forest" or "Gold vein", with the brush; a way chosen with the "How it places" switch stays for the next picks. Singly you place one animal; the brush sows herds. The players\' buildings, people and vehicles place singly only. The pointer selects objects: a click takes one, Shift + click adds or takes out, and a rectangle takes everything it covers of what "Rectangle takes" names. You drag the selection elsewhere, copy and paste it, also on another map, or remove it. One object shows its properties: kind, owner, level or profession, position, groups and the rules that use it; several show a summary and a common owner. "Eraser" takes objects off under the brush. "Find on the map…" leads to every object of a kind.',
    players:
      'Who plays, with which tribe and colour, and where each player starts. A start goes on the map with its buildings, people and stock. Here too: teams and attitudes, the room settings and the computer plan. "Compare starts" shows side by side what each player starts with and what lies around its start.',
    rules:
      'What happens during the game and how it ends. A rule has conditions and actions: once its conditions hold, the game carries out its actions. "Recipes" make whole sets of rules, such as attack waves or an objective with a reward. Places and groups are picked on the map. The page "How rules run" says when the game checks them.',
    texts:
      "The map's name and description, the texts of rules and objectives, the briefing pages, pictures and recordings. Every text can have several languages; the editor shows which translations are missing.",
    check:
      'What blocks play and what is worth checking. Each row leads to where you fix it; F8 goes to the next one. A note that should stay is marked "Intended". "Save to file" is at the bottom.',
  },
  maps: {
    library: {
      title: 'My maps',
      text: "All your maps, also listed among the game's maps. Open, duplicate, save to a file or delete a map there (a deleted map waits in the bin), start a new map or a copy of a game map, and return to the menu.",
    },
    saving: {
      title: 'Saving',
      text: 'A map from "My maps" saves by itself shortly after each change; whether it is saved shows beside the map\'s name on the top bar. A copy of a game map and a new map go into "My maps" at their first save (Ctrl + S).',
    },
    files: {
      title: 'Files',
      text: '"Save to file" writes the whole map into one ZIP file, to send or to keep. "Load from file" and "Load folder" in "My maps" and on the editor\'s first screen read such a file, or a map of the original game (ZIP, RAR, C2M, an EXE installer, a folder with map.dat), in as a new map.',
    },
    subMaps: {
      title: 'Sub-maps',
      text: 'A map may hold other maps, a cave for example. Each has its own terrain, objects, players, rules, texts and briefing pages; the pictures and recordings are shared. Add, name, describe and delete sub-maps on Rules, in the tab "Add-ons" below the list of add-ons. Once the map has sub-maps, the switch on the top bar chooses which one you edit, "Main map" or one of them, and also offers "Add sub-map". A rule takes the player to a sub-map with the action "travel to the sub-map" and back with "return to the main map". Sub-maps play in single-player only, and the main map holds "How the match ends" and the "Room settings". One undo history covers every map: undoing a step of another map shows that map.',
    },
    play: {
      title: 'Play',
      text: '"Play" (F5) checks the map first. When the game would not load it, the editor refuses and saves nothing: the dialog lists the problems, each with the way to its fix, and leads to Check. When the map is ready, the dialog "Play this map" says what happens, and only "Save and play" saves the map and opens an ordinary game start, with no test mode. To come back, press Esc in the game and choose "Back to the editor": the editor opens on the same stage, with the map as it was saved before the game and a new undo history.',
    },
    menu: {
      title: 'Menu and settings',
      text: "The gear at the right end of the top bar, and Esc when nothing else is going on, open the editor menu: the game's settings (graphics, interface scale, language, camera), this help and the way back to the game's menu. The interface scale and the graphics change at once. The language, the render scale and the like the editor takes once you close the settings, building the map view anew; your changes to the map stay.",
    },
  },
  rules: {
    checks: {
      one: 'Every {count} second the game checks every switched-on rule, from the top of the list down. It also checks once as soon as the map opens, so an opening briefing shows at once.',
      few: 'Every {count} seconds the game checks every switched-on rule, from the top of the list down. It also checks once as soon as the map opens, so an opening briefing shows at once.',
      many: 'Every {count} seconds the game checks every switched-on rule, from the top of the list down. It also checks once as soon as the map opens, so an opening briefing shows at once.',
    },
    fires:
      'A rule fires when as many of its conditions hold as it asks: all at once, any of them, at least half or none of them. Firing switches the rule off, then carries out its actions in order.',
    once: 'A rule fires once. To fire again, something must switch it on again: the rule itself ("Repeat") or another rule.',
    clock:
      'A rule\'s clock starts when the rule is switched on. "10 minutes have passed" in a rule switched on at minute 20 holds from minute 30.',
    levels:
      'The game remembers no condition: it reads each anew at every check. "Player 3 has at least 50 inhabitants" holds at exactly the checks at which it is true. So does a condition that a unit stands in an area: once the unit walks out, the condition no longer holds.',
    tryOut:
      'Try a rule out with "Play": it is an ordinary game with no test mode, so the editor never predicts when a rule fires.',
  },
  openKnowledge: 'Open Knowledge',
} as const;
