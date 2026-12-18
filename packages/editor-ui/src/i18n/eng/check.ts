export const check = {
  name: 'Check',
  summary: 'Whether the game loads the map and what is worth fixing.',
  previous: 'Previous',
  next: 'Next',
  previousTip: 'Previous problem (Shift + F4)',
  nextTip: 'Next problem (F4)',
  at: '{at} of {count}',
  listed: '{count} in the list',
  withEach: '{position} · {each}',
  each: '{at} of {count}',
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
  sectionLabel: '{title}: {count}',
  stage: 'stage {stage}',
  intended: 'Intended',
  intendedAll: 'Intended (all)',
  intendedTip: 'It stays in the list, dimmed, and no longer counts as a note',
  intendedAllTip:
    'Marks all these notes at once. They stay in the list, dimmed, and no longer count as notes',
  unmark: 'Remove the mark',
  unmarkAll: 'Remove the marks (all)',
  showEach: 'Show each ({count})',
  foldEach: 'Fold the list',
  clear: 'Nothing to fix. The map is ready to play.',
  trail: 'Check {at} of {count}',
  trailFixed: 'Check: fixed, {count} in the list',
  trailIntended: 'Check: intended, {count} in the list',
  jumped: '{at} of {count}: {problem}',
  jumpedNoPlace: '{at} of {count}: {problem} (no place on the map)',
  backToList: 'Back to the list',
  nothingToFix: 'There is nothing to fix.',
  foot: {
    note: 'A file with the map, to send to somebody or to keep as a copy. In a room you need not send it: the room hands the map to the players itself.',
    draftNote: {
      one: 'Saving to a file always works. Now it makes a draft: the editor opens it, and the game lists it greyed out with the reason, since {count} problem stops play.',
      few: 'Saving to a file always works. Now it makes a draft: the editor opens it, and the game lists it greyed out with the reason, since {count} problems stop play.',
      many: 'Saving to a file always works. Now it makes a draft: the editor opens it, and the game lists it greyed out with the reason, since {count} problems stop play.',
    },
    save: 'Save to file',
    saveDraft: 'Save to file (draft)',
    tip: 'One file with the whole map: its sub-maps, pictures and recordings.',
  },
  steps: {
    intended: 'marked "Intended"',
    unmarked: '"Intended" mark removed',
  },
  intendedFull: 'The map holds no more "Intended" marks. Remove one to mark another.',
  moreLinks: 'And {count} more: walk through them with F4 or "Next".',
  notRun:
    'The check of whether the game loads the map did not run. The list shows what the editor checked itself; it tries again after the next change.',
  omitted:
    'The game listed only part of the notes (it left out at least {count}). Fix those in the list and the next ones show.',
  fix: {
    rule: 'Open rule #{number}',
    namedRule: 'Open rule #{number} "{label}"',
    fill: {
      conditions: 'Fill in rule #{number}: condition {index}',
      actions: 'Fill in rule #{number}: action {index}',
    },
    line: {
      conditions: 'Open rule #{number}: condition {index}',
      actions: 'Open rule #{number}: action {index}',
    },
    group: 'Open group {number}',
    namedGroup: 'Open group "{label}"',
    place: 'Show the place ({x}, {y})',
    namedPlace: 'Show the place "{label}"',
    seat: 'Show player {seat}',
    players: 'Open the players',
    unit: 'Show on the map',
    text: 'Show the text',
    page: 'Open the briefing page',
    missingTexts: 'Show the missing texts',
    description: 'Write a description',
    mode: 'Open "Mode of another map"',
    file: 'Show the file',
    map: 'Show on the map',
    ending: 'Set how the match ends',
    plan: 'Show the computer plan of player {seat}',
    fillPlan: 'Fill in the computer plan of player {seat}',
  },
  problems: {
    players: {
      unlistedSeat:
        'The map names player {seat}, who is not on it. The game skips everything about that player.',
      addPlayers: 'Add players: nobody plays on this map yet.',
      placeStarts: "Place the players' starts: where each one begins, with a headquarters.",
      subMapWithoutPlayers: {
        one: '{count} sub-map has no players yet: add the ones who are to play on it.',
        few: '{count} sub-maps have no players yet: add the ones who are to play on them.',
        many: '{count} sub-maps have no players yet: add the ones who are to play on them.',
      },
      computerWithoutUnit: {
        one: '{count} player run by the computer has no unit and no rule names it: it does nothing in the match.',
        few: '{count} players run by the computer have no unit and no rule names them: they do nothing in the match.',
        many: '{count} players run by the computer have no unit and no rule names them: they do nothing in the match.',
      },
      noHeadquarters: {
        one: '{count} player a person may take has units on a skirmish but no headquarters, which a match usually starts from.',
        few: '{count} players a person may take have units on a skirmish but no headquarters, which a match usually starts from.',
        many: '{count} players a person may take have units on a skirmish but no headquarters, which a match usually starts from.',
      },
      closedWithUnits:
        'Player {seat} ({seatName}) is closed but has units on the map ({units}). None of them appear in the match.',
      closedNamedByRules:
        'Player {seat} ({seatName}) is closed but rules use it ({rules}). Those rules find none of its people or buildings.',
      defendWithoutCap:
        'In the plan of player {seat} ({seatName}), task {task} defends an area with at least {min} soldiers and no upper limit, and the game gives such a defence nobody. Set its most soldiers, or its fewest to 0.',
      bandLeastPastMost:
        'In the plan of player {seat} ({seatName}), task {task} takes at least {min} soldiers and at most {max}, so the game gives it nobody. Set its fewest no higher than its most.',
      offerAtNoComputer:
        'Player {seat} ({seatName}) has trade offers, but the game trades only at buildings of players the computer runs: these offers do not work.',
      foreignBuildings:
        "Player {seat} ({seatName}) owns buildings of another tribe's set ({buildings}). The game stands them and its people work in them, but with the professions' progression on, as it is by default, the player cannot upgrade them. Sets every tribe shares do not count.",
      startApart: {
        one: '{count} start lies on another land than most starts: its people cannot walk to the others.',
        few: '{count} starts lie on another land than most starts: their people cannot walk to the others.',
        many: '{count} starts lie on another land than most starts: their people cannot walk to the others.',
      },
      startOnScrap: {
        one: '{count} start stands on a scrap of land nobody can walk anywhere from.',
        few: '{count} starts stand on scraps of land nobody can walk anywhere from.',
        many: '{count} starts stand on scraps of land nobody can walk anywhere from.',
      },
    },
    rules: {
      repeatWithoutPause: {
        one: '{count} rule repeats with no pause of its own, so it acts every few seconds while its conditions hold.',
        few: '{count} rules repeat with no pause of their own, so they act every few seconds while their conditions hold.',
        many: '{count} rules repeat with no pause of their own, so they act every few seconds while their conditions hold.',
      },
      seatRunsAlike: {
        one: '{count} rule repeats for several players but uses neither “this player” nor anything each player has their own, so it does the same thing once per player.',
        few: '{count} rules repeat for several players but use neither “this player” nor anything each player has their own, so they do the same thing once per player.',
        many: '{count} rules repeat for several players but use neither “this player” nor anything each player has their own, so they do the same thing once per player.',
      },
      randomCountPastRules: {
        one: '{count} action draws more rules than it lists: it switches every listed rule on, without a draw.',
        few: '{count} actions draw more rules than they list: they switch every listed rule on, without a draw.',
        many: '{count} actions draw more rules than they list: they switch every listed rule on, without a draw.',
      },
      placeOffMap: {
        one: '{count} place lies off the map: the rules that use it find nothing there.',
        few: '{count} places lie off the map: the rules that use them find nothing there.',
        many: '{count} places lie off the map: the rules that use them find nothing there.',
      },
      chestWithoutContents:
        'A rule lays the chest "{name}" without named contents: opened, it gives what its size number stands for, or nothing.',
      endingFolderGone:
        'The folder of rules the editor wrote for how the match ends is gone: the choice in "How the match ends" has no rules of its own any more.',
      noWayToWin: 'No rule the game plays gives a win: the game loads the map, but nobody can win it.',
      endingWaiting:
        'How the match ends waits for players: its rule is written once the map has a human player and somebody to play against.',
      endingOutdated:
        'The rules of how the match ends were written for another kind of map or other players than this map has now: choose the ending again.',
      victoryOffMultiplayer:
        'This map is no skirmish yet has goal table rows: the game reads them only in a skirmish, so here the rules alone decide how the match ends.',
      neverSwitchedOn: {
        one: '{count} rule is off at the start and no other rule switches it on: it never fires.',
        few: '{count} rules are off at the start and no other rule switches them on: they never fire.',
        many: '{count} rules are off at the start and no other rule switches them on: they never fire.',
      },
      anyWithoutConditions: {
        one: '{count} rule waits for "any of the conditions" and has none: it never fires.',
        few: '{count} rules wait for "any of the conditions" and have none: they never fire.',
        many: '{count} rules wait for "any of the conditions" and have none: they never fire.',
      },
      pauseUnpaced: {
        one: '{count} rule repeats, and its last time condition holds the repeats back only where every condition must hold: here it does not.',
        few: '{count} rules repeat, and their last time condition holds the repeats back only where every condition must hold: here it does not.',
        many: '{count} rules repeat, and their last time condition holds the repeats back only where every condition must hold: here it does not.',
      },
      untaggedGroup: {
        one: 'In {count} rule line an action acts on the units never given a group: it removes, hands over, sends, moves, rebuilds, regroups, equips or stocks them, or changes their behaviour or overlay. They are nearly all of their kind, of every player, and the player field does not narrow it.',
        few: 'In {count} rule lines an action acts on the units never given a group: it removes, hands over, sends, moves, rebuilds, regroups, equips or stocks them, or changes their behaviour or overlay. They are nearly all of their kind, of every player, and the player field does not narrow it.',
        many: 'In {count} rule lines an action acts on the units never given a group: it removes, hands over, sends, moves, rebuilds, regroups, equips or stocks them, or changes their behaviour or overlay. They are nearly all of their kind, of every player, and the player field does not narrow it.',
      },
      emptyGroupDied: {
        one: '{count} condition waits for a group to be gone that nothing ever gets into: it holds from the start of the match.',
        few: '{count} conditions wait for groups to be gone that nothing ever gets into: they hold from the start of the match.',
        many: '{count} conditions wait for groups to be gone that nothing ever gets into: they hold from the start of the match.',
      },
      tributeWithoutGoods: {
        one: '{count} tribute opens without goods: no rule asks for goods of it after it opens, so it counts as paid at once.',
        few: '{count} tributes open without goods: no rule asks for goods of them after they open, so they count as paid at once.',
        many: '{count} tributes open without goods: no rule asks for goods of them after they open, so they count as paid at once.',
      },
      signalUnheard: {
        one: '{count} signal goes to a player whose computer plan does not wait for it: the game drops it.',
        few: '{count} signals go to players whose computer plans do not wait for them: the game drops them.',
        many: '{count} signals go to players whose computer plans do not wait for them: the game drops them.',
      },
      countUngroups: {
        one: '{count} count takes what it counts out of every group, while the player has placed such units in groups: they leave them when the count is checked. "Just count them" keeps the groups.',
        few: '{count} counts take what they count out of every group, while the players have placed such units in groups: they leave them when the counts are checked. "Just count them" keeps the groups.',
        many: '{count} counts take what they count out of every group, while the players have placed such units in groups: they leave them when the counts are checked. "Just count them" keeps the groups.',
      },
      readsItself: {
        one: '{count} rule waits for itself to hold: the game cannot judge it, so it never fires.',
        few: '{count} rules wait for themselves to hold: the game cannot judge them, so they never fire.',
        many: '{count} rules wait for themselves to hold: the game cannot judge them, so they never fire.',
      },
      runsInLoop: {
        one: '{count} action runs the actions of a rule that leads back to its own rule: the runs stop where they come back to a rule whose actions are running already.',
        few: '{count} actions run the actions of rules that lead back to their own rules: the runs stop where they come back to a rule whose actions are running already.',
        many: '{count} actions run the actions of rules that lead back to their own rules: the runs stop where they come back to a rule whose actions are running already.',
      },
      counterNeverChanges: {
        one: '{count} condition compares a counter that no rule sets or changes: its answer never changes.',
        few: '{count} conditions compare a counter that no rule sets or changes: their answer never changes.',
        many: '{count} conditions compare a counter that no rule sets or changes: their answer never changes.',
      },
      sharedOnlyMain: {
        one: "{count} shared counter is named by the main map's rules alone: no sub-map reads or changes it.",
        few: "{count} shared counters are named by the main map's rules alone: no sub-map reads or changes them.",
        many: "{count} shared counters are named by the main map's rules alone: no sub-map reads or changes them.",
      },
      movedWithinArea: {
        one: '{count} move out of an area ends at a point inside that area: the game moves nobody there. Pick a point outside the area.',
        few: '{count} moves out of an area end at a point inside that area: the game moves nobody there. Pick points outside the areas.',
        many: '{count} moves out of an area end at a point inside that area: the game moves nobody there. Pick points outside the areas.',
      },
      travelOnMultiplayer: {
        one: '{count} action leaves for another map, and a multiplayer room cannot start a map that does. Remove it or take the map off the multiplayer list.',
        few: '{count} actions leave for another map, and a multiplayer room cannot start a map that does. Remove them or take the map off the multiplayer list.',
        many: '{count} actions leave for another map, and a multiplayer room cannot start a map that does. Remove them or take the map off the multiplayer list.',
      },
      unusedPlace: {
        one: '{count} place is used by no rule and no computer plan: it may be left over from a deleted rule.',
        few: '{count} places are used by no rule and no computer plan: they may be left over from deleted rules.',
        many: '{count} places are used by no rule and no computer plan: they may be left over from deleted rules.',
      },
      unusedGroup: {
        one: '{count} group is used by no rule and no computer plan: being in it changes nothing in the match.',
        few: '{count} groups are used by no rule and no computer plan: being in them changes nothing in the match.',
        many: '{count} groups are used by no rule and no computer plan: being in them changes nothing in the match.',
      },
    },
    texts: {
      missingMainLanguage: {
        one: "{count} text has no version in the map's language: the player sees it in another language or not at all.",
        few: "{count} texts have no version in the map's language: the player sees them in another language or not at all.",
        many: "{count} texts have no version in the map's language: the player sees them in another language or not at all.",
      },
      unusedFile: {
        one: '{count} file of the map is used nowhere and still counts towards the file limit.',
        few: '{count} files of the map are used nowhere and still count towards the file limit.',
        many: '{count} files of the map are used nowhere and still count towards the file limit.',
      },
      writeDescription: 'Add a short description of the map for the map list.',
      filmsStayBehind: {
        one: '{count} video does not fit in what a multiplayer room can send: players who get the map from the room play without it.',
        few: '{count} videos do not fit in what a multiplayer room can send: players who get the map from the room play without them.',
        many: '{count} videos do not fit in what a multiplayer room can send: players who get the map from the room play without them.',
      },
      missingTranslations: {
        one: '{count} text is missing {language}: the player sees it {fallback}.',
        few: '{count} texts are missing {language}: the player sees them {fallback}.',
        many: '{count} texts are missing {language}: the player sees them {fallback}.',
      },
    },
    terrain: {
      unknownMaterial:
        'The map names the ground "{name}", which this version of the game does not know: the editor picks no patterns or transitions for it.',
      unknownPattern:
        'The map uses the ground pattern "{name}", which this version of the game does not know: the game shows those cells otherwise, and people walk on them as on plain land.',
      unknownTransition:
        'The map uses the ground transition "{name}", which this version of the game does not know: the game does not draw it.',
    },
    objects: {
      unknownObjectType:
        'The map places the object "{name}", which this version of the game does not know: the game does not place it.',
      chestWithoutContents:
        'The chest "{name}" has no named contents: opened, it gives what its level number stands for, or nothing.',
      fishOffWater: {
        one: '{count} fish shoal lies off the water: no fisher catches it.',
        few: '{count} fish shoals lie off the water: no fisher catches them.',
        many: '{count} fish shoals lie off the water: no fisher catches them.',
      },
      unitOffLand: {
        one: '{count} unit stands on water or on ground nobody can walk on: it gets stuck in the match.',
        few: '{count} units stand on water or on ground nobody can walk on: they get stuck in the match.',
        many: '{count} units stand on water or on ground nobody can walk on: they get stuck in the match.',
      },
      ignoredLink: {
        one: '{count} person has a home or workplace the game ignores: a home that is no home, work in a home, another trade, another player, a full or unknown building.',
        few: '{count} people have a home or workplace the game ignores: a home that is no home, work in a home, another trade, another player, a full or unknown building.',
        many: '{count} people have a home or workplace the game ignores: a home that is no home, work in a home, another trade, another player, a full or unknown building.',
      },
      houseInWater: {
        one: '{count} building stands or has its door in water: the game does not place it.',
        few: '{count} buildings stand or have their doors in water: the game does not place them.',
        many: '{count} buildings stand or have their doors in water: the game does not place them.',
      },
    },
    check: {
      staleMark: {
        one: '{count} "Intended" mark is about something the map no longer has: it marks nothing.',
        few: '{count} "Intended" marks are about something the map no longer has: they mark nothing.',
        many: '{count} "Intended" marks are about something the map no longer has: they mark nothing.',
      },
    },
    blocks: {
      emptyField: {
        one: 'The rules hold {count} empty field "{field}" (rules with such fields: {subjects}). The game does not load the map until you fill it in.',
        few: 'The rules hold {count} empty fields "{field}" (rules with such fields: {subjects}). The game does not load the map until you fill them in.',
        many: 'The rules hold {count} empty fields "{field}" (rules with such fields: {subjects}). The game does not load the map until you fill them in.',
      },
      emptyPlanField: {
        one: 'The computer plan of player {seat} ({seatName}) has {count} empty field. The game does not load the map until you fill it in.',
        few: 'The computer plan of player {seat} ({seatName}) has {count} empty fields. The game does not load the map until you fill them in.',
        many: 'The computer plan of player {seat} ({seatName}) has {count} empty fields. The game does not load the map until you fill them in.',
      },
    },
  },
  /** What converting an original-format map could not carry over, a row each. */
  conversion: {
    noScript: 'The map has no script: no players, buildings, people or rules.',
    noTexts: 'The map has no texts: no description, rule texts or briefing pages.',
    lostRows:
      'Rows of the original that the map format cannot hold, left out; the map may play differently because of it: {count}.',
    resolvedLines:
      'Rule lines the conversion left out or replaced: an action the game cannot act on was left out, and a condition the game always judges the same way was saved as "at once" or "never": {count}.',
    unreadSeatRows:
      'Rows about the seats left out because the game does nothing with them (a name or flag of a seat the map lacks, a relation to a player that is no seat, a ban of something the game does not have, a repeated computer condition): {count}.',
    skippedUnits:
      'Buildings, people and animals left out as the game leaves them out, because the game data lacks their name or they stand off the map or on a taken spot: {count}.',
    droppedDetails:
      'Details of buildings and people left out as the game leaves them out (a good the game does not know, or a link to something not on the map): {count}.',
    missingTexts: 'Texts the rules name that the map folder lacks, left empty: {count}.',
    missingPages: 'Briefing pages the rules open that the map folder lacks, left empty: {count}.',
  },
} as const;
