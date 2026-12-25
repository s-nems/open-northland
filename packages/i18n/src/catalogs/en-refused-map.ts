/** Why the game does not play a map, in the lists that show it and when a start refuses it. */
export const enRefusedMap = {
  /** The tags after a refused map's name, beside "From the editor". */
  draftTag: 'draft',
  newerTag: 'from a newer version of the game',
  title: 'The game will not load this map.',
  newerTitle: 'This map cannot be played yet.',
  draftNote: 'It is a draft from the map editor: fix it there and it returns to the list as a normal map.',
  openInEditor: 'Open in editor',
  /** The play button's hint on a refused map, and the title of a start the game refused. */
  cannotPlay: 'The game will not load this map',
  reasons: {
    assetTooLarge: 'One of the map’s pictures or recordings is too large.',
    tooLarge: 'The map is too large for the game to load.',
    missingFiles: 'Some of the map’s files are missing.',
    damaged: 'The map’s files are damaged.',
    tooManySubMaps: 'The map has more sub-maps than the game loads ({max}).',
    newer: 'Made with version {release}. Update the game to play it.',
    newerUnnamed: 'Made with a newer version of the game. Update the game to play it.',
    mixedFormats: 'The map’s files come from different versions of the game.',
    unliftable: 'The map was made with an older version of the game and could not be brought up to this one.',
    emptyField: 'A rule of the map has a field left to fill in.',
    dangling: 'The map points to something it no longer holds.',
    /** A group of another kind than a rule's field takes; each kind as `{found}` and `{expected}` read it. */
    wrongGroupKind: 'A rule of the map names a group of {found} where it takes a group of {expected}.',
    groupKinds: { people: 'people', vehicles: 'vehicles', buildings: 'buildings', animals: 'animals' },
    placeMoves: 'A computer player’s plan or a rule uses a place that moves where one that stays is needed.',
    subMapStartsItself: 'A sub-map of the map starts itself.',
    subMapCycle: 'The map’s sub-maps start one another without end.',
    thisSeatOutside: 'A rule names “this player” without being repeated for players.',
    perSeatOutside: 'The map names something each player has one of where no player is given.',
    seatRuleAmbiguous:
      'A condition or a computer player’s plan reads a rule repeated for players that does not run for its player.',
    tooManyTributes: 'The map holds too many tributes: counted once per player, more than {max}.',
    missingNames: {
      tribe: {
        one: 'The map uses a tribe this version of the game does not have: {names}.',
        many: 'The map uses tribes this version of the game does not have: {names}.',
      },
      species: {
        one: 'The map uses an animal this version of the game does not have: {names}.',
        many: 'The map uses animals this version of the game does not have: {names}.',
      },
      profession: {
        one: 'The map uses a trade this version of the game does not have: {names}.',
        many: 'The map uses trades this version of the game does not have: {names}.',
      },
      monster: {
        one: 'The map uses a monster this version of the game does not have: {names}.',
        many: 'The map uses monsters this version of the game does not have: {names}.',
      },
      hero: {
        one: 'The map uses a hero this version of the game does not have: {names}.',
        many: 'The map uses heroes this version of the game does not have: {names}.',
      },
      good: {
        one: 'The map uses a good this version of the game does not have: {names}.',
        many: 'The map uses goods this version of the game does not have: {names}.',
      },
      vehicle: {
        one: 'The map uses a vehicle this version of the game does not have: {names}.',
        many: 'The map uses vehicles this version of the game does not have: {names}.',
      },
      building: {
        one: 'The map uses a building this version of the game does not have: {names}.',
        many: 'The map uses buildings this version of the game does not have: {names}.',
      },
      landscape: {
        one: 'The map uses a landscape object this version of the game does not have: {names}.',
        many: 'The map uses landscape objects this version of the game does not have: {names}.',
      },
      ground: {
        one: 'The map uses a kind of ground this version of the game does not have: {names}.',
        many: 'The map uses kinds of ground this version of the game does not have: {names}.',
      },
      experienceTrack: {
        one: 'The map uses a kind of experience this version of the game does not have: {names}.',
        many: 'The map uses kinds of experience this version of the game does not have: {names}.',
      },
      palette: {
        one: 'The map uses a settler look this version of the game does not have: {names}.',
        many: 'The map uses settler looks this version of the game does not have: {names}.',
      },
      buildingSet: {
        one: 'The map uses a set of buildings this version of the game does not have: {names}.',
        many: 'The map uses sets of buildings this version of the game does not have: {names}.',
      },
    },
    name: '“{name}”',
    moreNames: '{names} and {count} more',
    buildingNotInSet:
      'The map uses the building “{houseType}” from the set “{set}”, which has no such building in this version of the game.',
    buildingVariantRequired:
      'The map uses the building “{houseType}” from the set “{set}” without saying which of its looks it means.',
    unknownBuildingVariant:
      'The map uses the look “{variant}” of the building “{houseType}” from the set “{set}”, which this version of the game does not have.',
    buildingStageOutOfRange:
      'The map uses the building “{houseType}” from the set “{set}” at stage {stage}, and this version of the game has only {stages} stages of it.',
    buildingNotStaged:
      'The map uses the building “{houseType}” from the set “{set}” at stage {stage}, and this version of the game has it at one stage only.',
    unfitEquipment: 'A person (“{job}”) holds “{good}”, which such a person cannot hold in that place.',
    unfitBody: 'A child has hit points or a size of its own, but a child has those of its age.',
    itemBase:
      'The item “{item}” uses “{base}” as its base, which is no matching equipment for slot “{slot}”.',
    notEquipment: 'A rule gives people “{good}”, which no slot of their equipment takes.',
    notWeapon: 'A rule that replaces people’s weapons names “{good}”, which is no weapon.',
    notChest: 'The map names chest contents for “{name}”, which is no chest.',
    unofferedFigure:
      'The map uses “{who}” of the tribe “{tribe}”, which that tribe does not have in this version of the game.',
    unofferedIdentity: 'The map uses “{who}”, which no tribe has in this version of the game.',
    notAPeople: 'The map makes a person of the tribe “{tribe}”, which is a tribe of monsters or animals.',
    noOwnPeople:
      'Player {seat} plays “{tribe}”, a tribe of monsters or animals, and a person of that player does not say which tribe he is of.',
    editorNoOwnPeople:
      'A player (player {seat} in the editor) plays “{tribe}”, a tribe of monsters or animals, and a person of that player does not say which tribe he is of.',
    noSeatTribe:
      'Something on the map belongs to player {seat}, whom the map does not have, and does not say which tribe it is of.',
    editorNoSeatTribe:
      'Something on the map belongs to a player the map does not have (player {seat} in the editor) and does not say which tribe it is of.',
    noPeopleNamed: 'A rule of the map makes a person without saying which tribe he is of.',
    offMap: 'Something on the map stands outside its edges.',
    pageTextTooLong: 'A briefing page’s text is too long.',
    lobbyOffMultiplayer: 'The map sets up a lobby, yet it is no multiplayer map or it is a sub-map.',
    armedProfessionLine: 'A map rule names a weapon with a permit or a profession, which takes none.',
    assets: 'A picture or recording of the map is missing or damaged.',
    noPersonSeat: 'The map has no player a person can play.',
    seatWithoutUnit: 'Player {seat} ({name}) has no unit.',
    unnamedSeatWithoutUnit: 'Player {seat} has no unit.',
    editorSeatWithoutUnit: 'Player “{name}” (player {seat} in the editor) has no unit.',
    unnamedEditorSeatWithoutUnit: 'In the editor, player {seat} has no unit.',
  },
} as const;
