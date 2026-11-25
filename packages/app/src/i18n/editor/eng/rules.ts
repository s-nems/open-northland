import type { RuleVocabulary } from '@open-northland/editor/rules';

/** `one` for the count 1, `many` for every other; English has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

const hexes = (before: string, after: string) =>
  counted(`${before} {range} hex ${after}`, `${before} {range} hexes ${after}`);

export const rules = {
  name: 'Rules',
  summary: 'What happens during the match and how it ends.',
  vocabulary: {
    goals: {
      True: 'at once (no condition)',
      BuildVehicles: counted(
        'player {player} owns at least {amount} vehicle of the type {vehicleType}[, the counted vehicles joining group {vehicles}]',
        'player {player} owns at least {amount} vehicles of the type {vehicleType}[, the counted vehicles joining group {vehicles}]',
      ),
      BuildHumans: counted(
        'player {player} has at least {amount} person with the profession {job}[, the counted people joining group {people}]',
        'player {player} has at least {amount} people with the profession {job}[, the counted people joining group {people}]',
      ),
      BuildHouses:
        'player {player} has at least {amount} × {houseType} (construction sites not counted)[, the counted buildings joining group {buildings}]',
      GoodsInVehicles: 'the vehicles of group {vehicles} carry at least {amount} × {good} in total',
      GoodsInHouses: 'the buildings of group {buildings} hold at least {amount} × {good} in stock in total',
      GoodsGlobal: 'player {player} has at least {amount} × {good} in stock',
      FindPos: 'player {player} has revealed point {point}',
      FindHumans: 'someone in group {people} stands on ground player {player} has revealed',
      FindVehicles: 'a vehicle in group {vehicles} stands on ground player {player} has revealed',
      FindHouses: 'a building in group {buildings} stands on ground player {player} has revealed',
      FindPosByHumans: 'someone in group {people} is in area {area}',
      FindPosByVehicles: 'a vehicle in group {vehicles} is in area {area}',
      FindHumansByHumans: hexes('someone in group {people} is within', 'of someone in group {otherPeople}'),
      FindHumansByVehicles: hexes('a vehicle in group {vehicles} is within', 'of someone in group {people}'),
      FindVehiclesByVehicles: hexes(
        'a vehicle in group {vehicles} is within',
        'of a vehicle in group {otherVehicles}',
      ),
      FindHousesByHumans: hexes('someone in group {people} is within', 'of a building in group {buildings}'),
      FindHousesByVehicles: hexes(
        'a vehicle in group {vehicles} is within',
        'of a building in group {buildings}',
      ),
      HumansDied: 'nobody in group {people} is alive',
      VehiclesDied: 'no vehicle in group {vehicles} is left',
      HousesDied: 'no building in group {buildings} is standing',
      PlayerDied: 'player {player} is out',
      FindPosByPlayersMapMoveable: 'player {player} has someone in area {area} (a person or a vehicle)',
      BuildHouseOnContinent:
        'player {player} has a building {houseType} on the same land as point {point} (construction sites not counted)',
      DiplomacyState: 'player {player} has a {stance} attitude toward player {otherPlayer}',
      HumansWithHome: counted(
        'player {player} has at least {amount} adult who lives in a home',
        'player {player} has at least {amount} adults who live in a home',
      ),
      NumberOfSoldiers: counted(
        'player {player} has at least {amount} soldier',
        'player {player} has at least {amount} soldiers',
      ),
      DetectGuide: 'player {player} has a signpost in area {area}',
      TimeGone: '{seconds} has passed since this rule was switched on',
      CheckMission: 'the conditions of rule {rule} hold right now',
      PayTribute: 'tribute {tribute} is paid',
      Population: counted(
        'player {player} has at least {amount} inhabitant',
        'player {player} has at least {amount} inhabitants',
      ),
      PlayerSeen: 'player {player} has met player {otherPlayer}',
      IsHumanInVehicle: 'everyone in group {people} is aboard a vehicle of group {vehicles}',
      FindHumansByPlayersMM: hexes(
        'a person or vehicle of player {player} is within',
        'of someone in group {people}',
      ),
      SoldiersDied: counted(
        'at least {amount} soldier of player {player} has died',
        'at least {amount} soldiers of player {player} have died',
      ),
      AnimalsDied: 'no animal in group {animals} is alive',
      PlayerAttackedByPlayer: 'player {player} has hurt someone of player {otherPlayer}',
      JobEnabled: 'player {player} has discovered the profession {job}[ (tribe: {tribe})]',
      GoodProduceable: 'player {player} can make the good {good}[ (tribe: {tribe})]',
      NumberOfHumansDied: counted(
        'at least {amount} person of player {player} has died',
        'at least {amount} people of player {player} have died',
      ),
      FindAnimals: 'an animal in group {animals} stands on ground player {player} has revealed',
      NumberOfGoodsTraded: counted(
        'merchants of player {player} have taken at least {amount} unit of goods from player {otherPlayer}',
        'merchants of player {player} have taken at least {amount} units of goods from player {otherPlayer}',
      ),
      HumanAttachedToWorkHouse: counted(
        'player {player} has at least {amount} person with the profession {job} who has a workplace',
        'player {player} has at least {amount} people with the profession {job} who have a workplace',
      ),
      CheckNumberOfWildAnimals: counted(
        'at least {amount} animal of the species {tribe} lives wild on the map',
        'at least {amount} animals of the species {tribe} live wild on the map',
      ),
      RandomTimeGone:
        'a random time ({half} up to just under {seconds}) has passed since this rule was switched on',
      IfMissionIsActive: 'rule {rule} is switched on and waits for its conditions',
      NumberOfAnimals: {
        seat: counted(
          'player {player} owns at least {amount} animal of the species {tribe}',
          'player {player} owns at least {amount} animals of the species {tribe}',
        ),
        wild: counted(
          'at least {amount} animal of the species {tribe} lives wild on the map',
          'at least {amount} animals of the species {tribe} live wild on the map',
        ),
      },
      NumberOfHumansKilled: counted(
        'player {player} has killed at least {amount} person',
        'player {player} has killed at least {amount} people',
      ),
      HumanIsOnContinent: 'someone in group {people} is on the same land as point {point}',
      IsMissionDone: 'rule {rule} has already fired',
      NumberOfSoldiersNearPos: counted(
        'player {player} has at least {amount} soldier in area {area} (heroes not counted)',
        'player {player} has at least {amount} soldiers in area {area} (heroes not counted)',
      ),
      NumberOfCivilainsNearPos: counted(
        'player {player} has at least {amount} civilian in area {area} (heroes not counted)',
        'player {player} has at least {amount} civilians in area {area} (heroes not counted)',
      ),
      ChestNearPos: 'an unopened chest lies in area {area}',
      NumberOfGoodsInArea:
        'area {area} holds at least {amount} × {good} (the ground and the stock of the buildings of player {player} count)',
      NumberOfHousesInArea:
        'player {player} has at least {amount} × {houseType} in area {area} (construction sites not counted)',
      NumberOfGoodsInHousesInArea:
        'the buildings of player {player} in area {area} hold at least {amount} × {good} in stock in total',
      NumberOfVehiclesInArea: counted(
        'player {player} has at least {amount} vehicle of the type {vehicleType} in area {area}',
        'player {player} has at least {amount} vehicles of the type {vehicleType} in area {area}',
      ),
      NumberOfAnimalsInArea: {
        seat: counted(
          'player {player} has at least {amount} animal of the species {tribe} in area {area}',
          'player {player} has at least {amount} animals of the species {tribe} in area {area}',
        ),
        wild: counted(
          'at least {amount} animal of the species {tribe} lives wild in area {area}',
          'at least {amount} animals of the species {tribe} live wild in area {area}',
        ),
      },
      CheckHumanJob: 'someone in group {people} has the profession {job}',
      NumberOfGoodsInVehiclesInArea:
        'the vehicles of the type {vehicleType} of player {player} in area {area} carry at least {amount} × {good} in total',
      IsAnyLandscapeOnPoint: 'an object stands at point {point}',
      IsLandscapePlayer10ConstructionSignOnPoint:
        'a construction sign of player 10 stands at point {point} (the game does not check this)',
    },
    results: {
      None: 'do nothing',
      SetHuman:
        'player {player} gets: {job} at point {point}[, tribe: {tribe}][, group: {people}][, behaviour: {behaviour}]',
      SetVehicle: {
        on: 'player {player} gets: {vehicleType} with its commander at point {point}[, tribe: {tribe}][, group: {vehicles}]',
        off: 'player {player} gets: {vehicleType} at point {point}[, tribe: {tribe}][, group: {vehicles}]',
      },
      SetHouse: {
        on: 'player {player} gets: {house} near point {point}[, group: {buildings}]',
        off: 'player {player} gets: {house} near point {point}, as a construction site[, group: {buildings}]',
      },
      SetLandscape: {
        place: 'place object {landscape} at point {point}[, size {level}]',
        force: 'place object {landscape} at point {point}[, size {level}], even on taken ground',
        clear: 'remove the object at point {point} (size 0)',
      },
      RemoveHumans: 'the people of group {people} vanish from the map (not counted as killed)',
      RemoveVehicles: 'the vehicles of group {vehicles} vanish from the map',
      RemoveHouses: 'the buildings of group {buildings} vanish from the map',
      RemoveLandscape: 'remove the object at point {point}',
      PlayCutscene: {
        on: 'show briefing {page} (the mission book will open on it)',
        off: 'show briefing {page}',
      },
      ActivateMission: 'switch on rule {rule}',
      DeactivateMission: 'switch off rule {rule}',
      MissionWon: 'player {player} wins',
      MissionFailed: 'player {player} loses',
      AllowMap: 'unlock map {map}',
      CloseMap: 'lock map {map} (the game does not run this)',
      ExploreArea: {
        area: 'reveal area {area} to player {player}',
        wholeMap: 'reveal the whole map to player {player}',
      },
      Exit: 'end the map',
      SetExternalFlag: {
        on: 'send signal {signal} to the computer of player {player}',
        off: 'withdraw signal {signal} from the computer of player {player}',
      },
      SetDiplomacy: 'set the attitude of player {player} toward player {otherPlayer}: {stance}',
      SetVisible: {
        on: 'show rule {rule} in the mission objectives',
        off: 'hide rule {rule} from the mission objectives',
      },
      ChangeHumanPlayerId: 'player {player} takes over group {people}',
      ChangePlayerPlayerId: 'player {otherPlayer} takes over everything of player {player}',
      SendHuman: 'send group {people} to point {point}',
      SendVehicle: 'send the vehicles of group {vehicles} to point {point}',
      DockVehicle: 'the ships of group {vehicles} moor at the shore at point {point}',
      PlaySound: 'play sound {sound} at point {point}',
      CreateTribute:
        'open tribute {tribute} from player {player} to player {otherPlayer}, description: {text}',
      AddTributeGoods: 'add to tribute {tribute}: {amount} × {good}',
      AllowJob: 'lift the map ban for player {player}, profession: {job}[, tribe: {tribe}]',
      AllowHouse: 'lift the map ban for player {player}, building: {houseType}[, tribe: {tribe}]',
      AddGoodsToHouses: 'put into the buildings of group {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'travel to the sub-map {map}',
        separate: 'travel to map {map}',
      },
      EndSubMission: 'return to the main map',
      ChangeVehiclesPlayerId:
        'player {player} takes over the vehicles of group {vehicles}, while the crews keep their owner',
      ChangeHousesPlayerId: 'player {player} takes over the buildings of group {buildings}',
      SetImportHumanFlag: {
        on: 'show the marker above the heads of the people of group {people}',
        off: 'hide the marker above the heads of the people of group {people}',
      },
      EnableJob: 'player {player} gets the discovery of the profession: {job}[, tribe: {tribe}]',
      EnableHouse: 'player {player} gets the discovery of the building: {houseType}[, tribe: {tribe}]',
      DisableAll: 'switch off every rule',
      AddGoodsToVehicle: 'load onto the vehicles of group {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'put into the warehouses of player {player}: {amount} × {good}',
      AllowGood: 'lift the map ban for player {player}, product: {good}[, tribe: {tribe}]',
      EnableGood: 'player {player} gets the discovery of the product: {good}[, tribe: {tribe}]',
      ChangePlayerIdInArea: 'player {otherPlayer} takes over everything player {player} has in area {area}',
      SetDiplomacyNotChangeableFlag: {
        on: 'lock attitude changes between players {player} and {otherPlayer}',
        off: 'unlock attitude changes between players {player} and {otherPlayer}',
      },
      RemoveFXWaveLandscapeInArea: 'remove the waves from area {area}',
      '1 Open/0 CloseWallGate': {
        on: 'open the gate of player {player} at point {point}',
        off: 'close the gate of player {player} at point {point}',
      },
      'Mission quit and play video': 'end the map and play film {film}',
      SetPlayerBehaviourFlag: {
        on: 'the people player {player} has on the map now get the behaviour: {behaviour}',
        off: 'the people player {player} has on the map now lose the behaviour: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'group {people} gets the behaviour: {behaviour}',
        off: 'group {people} loses the behaviour: {behaviour}',
      },
      SetRandomChestOnRandomPos: 'drop a chest somewhere on the map, contents, one of: {chestKinds}',
      RemoveHumansNearPos: 'remove everyone from area {area}',
      StopHumanByPlayerId: 'stop every walking person of player {player}',
      SetAnimal:
        'an animal appears at point {point}: {tribe}[, owner: player {player}][, group: {animals}][, age: {job}][, behaviour: {behaviour}]',
      RemoveAnimals: 'animal group {animals} vanishes from the map',
      ChangeHumanObjectIdInArea: 'the people of player {player} in area {area} join group {people}',
      HealHumansInArea: 'heal everyone in area {area}',
      ClearTribute: 'withdraw tribute {tribute}',
      SetGuiMarker: 'put marker {marker} at point {point}',
      SetHumanName: 'the first person of group {people} is named {text}',
      SetWeather: {
        rain: 'set the weather in square {square}: rain, density {density}',
        snow: 'set the weather in square {square}: snow, density {density}',
        clear: 'set the weather in square {square}: no rain or snow',
      },
      StartEarthQuake: 'start an earthquake for {seconds}',
      SelectHuman: {
        on: 'follow the first person of group {people} with the camera, without selecting them',
        off: 'select the first person of group {people} and follow them with the camera',
      },
      AddGoodsToMapArea: {
        on: 'drop in area {area}: {amount} × {good}, into the buildings of player {player} first',
        off: 'drop in area {area}: {amount} × {good}',
      },
      RemoveGoodsFromMapArea: {
        on: 'take away from area {area}: {amount} × {good}, from the stock of the buildings of player {player} first',
        off: 'take away from area {area}: {amount} × {good}',
      },
      ChangeMissionIdOfHumanInRange: 'the people of player {player} in area {area} join group {people}',
      ChangeMissionIdOfPlayer: 'every person of player {player} joins group {people}',
      SetVertexColor: 'tint the ground in area {area}, tint: {tint}',
      RemoveLandscapesInArea: 'remove every object from area {area}',
      MoveUnitsInArea:
        'move the people and vehicles of player {player} from area {area} to point {destination} at once, without walking, at most: people {mostPeople}, vehicles {mostVehicles}',
      SetHouseExtensionLevel:
        'rebuild the buildings of group {buildings} at level {level} (workers, residents and stock are lost)',
      InfoClear: {
        seat: 'clear info line {line} of player {player}',
        every: 'clear info line {line} of every player',
      },
      InfoShowString: {
        seat: 'player {player} sees on info line {line}: {text}',
        every: 'every player sees on info line {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: 'player {player} sees on info line {line}: {text} with the live count of the good {good} in area {area}[, fixed second number in the text: {second}]',
        every:
          'every player sees on info line {line}: {text} with the live count of the good {good} in area {area}[, fixed second number in the text: {second}]',
      },
      InfoCountHousesInArea: {
        seat: 'player {player} sees on info line {line}: {text} with the live count of buildings of the type {houseType} in area {area}[, fixed second number in the text: {second}]',
        every:
          'every player sees on info line {line}: {text} with the live count of buildings of the type {houseType} in area {area}[, fixed second number in the text: {second}]',
      },
      InfoCountHumenInArea: {
        seat: 'player {player} sees on info line {line}: {text} with the live count of people in area {area}[, fixed second number in the text: {second}]',
        every:
          'every player sees on info line {line}: {text} with the live count of people in area {area}[, fixed second number in the text: {second}]',
      },
      InfoCountSoldiersInArea: {
        seat: 'player {player} sees on info line {line}: {text} with the live count of soldiers in area {area}[, fixed second number in the text: {second}]',
        every:
          'every player sees on info line {line}: {text} with the live count of soldiers in area {area}[, fixed second number in the text: {second}]',
      },
      InfoCountAnimalsInArea: {
        seat: 'player {player} sees on info line {line}: {text} with the live count of animals of the species {tribe} in area {area}[, fixed second number in the text: {second}]',
        every:
          'every player sees on info line {line}: {text} with the live count of animals of the species {tribe} in area {area}[, fixed second number in the text: {second}]',
      },
      RemoveFXSmokeLandscapeInArea: 'remove the smoke from area {area}',
      ChangeAnimalPlayerIdInArea: {
        seats:
          'player {otherPlayer} takes over the animals of player {player} in area {area}: up to {amount} × {tribe}',
        fromWild: 'player {otherPlayer} tames the wild animals in area {area}: up to {amount} × {tribe}',
        toWild: 'the animals of player {player} in area {area} turn wild: up to {amount} × {tribe}',
      },
      RemoveHPsOfHousesInArea: counted(
        'take {amount} hit point from the buildings of player {player} in area {area}',
        'take {amount} hit points from the buildings of player {player} in area {area}',
      ),
      RemoveBlockerLandscapeInArea: 'remove the invisible blockers from area {area}',
      RemoveFX1LandscapeInArea: 'remove fog and waterfalls from area {area}',
      RemoveFX2LandscapeInArea: 'remove fire and smoke from area {area}',
      SetCameraPosition: 'move the camera to point {point}',
      SetHumanX:
        'player {player} gets: {amount} × {job} at point {point}[, tribe: {tribe}][, group: {people}][, behaviour: {behaviour}]',
      RemoveHPsOfHousesInAreaX: counted(
        'take {amount} hit point from the buildings of player {player} in area {area}, except group {buildings}',
        'take {amount} hit points from the buildings of player {player} in area {area}, except group {buildings}',
      ),
      SetHouseOverlayState: {
        on: 'show overlay {slot} on the buildings of group {buildings}',
        off: 'hide overlay {slot} on the buildings of group {buildings}',
      },
      AttachHumanToVehicle: 'put group {people} aboard a vehicle of group {vehicles}',
      DetachHumanFromVehicle: 'group {people} gets off its vehicle',
      SetHouseBuildForbiddenArea: {
        on: 'forbid building in area {area}',
        off: 'allow building in area {area}',
      },
      MoveHuman: counted(
        'move up to {most} person of group {people} to point {point} at once, without walking',
        'move up to {most} people of group {people} to point {point} at once, without walking',
      ),
      SetHouseBehaviourFlag: {
        shielded: 'the buildings of group {buildings} cannot be destroyed',
        exposed: 'the buildings of group {buildings} can be destroyed',
        otherOn: 'the buildings of group {buildings} get unknown trait no. {bit}',
        otherOff: 'the buildings of group {buildings} lose unknown trait no. {bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        'the vehicles of player {player} in area {area} join group {vehicles}',
      RemoveVehiclesWithMissionId: {
        on: counted(
          'remove up to {most} vehicle of group {vehicles} with its crew',
          'remove up to {most} vehicles of group {vehicles} with their crews',
        ),
        off: counted(
          'remove up to {most} vehicle of group {vehicles}',
          'remove up to {most} vehicles of group {vehicles}',
        ),
      },
      SetImportLandscapeMarker: {
        on: 'put a story sign at point {point}',
        off: 'remove the story signs from point {point}',
      },
      SetVertexColorOnLand: 'tint only the land (no water) in area {area}, tint: {tint}',
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'the vehicles of player {player} on the same land as point {point} join group {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'the vehicles of group {vehicles} move to group {toVehicles}',
        leave: 'the vehicles of group {vehicles} leave their group',
      },
      SetRandomChestOnPosition: 'drop a chest near point {point}, contents, one of: {chestKinds}',
      SetMapAreaMarker: {
        on: 'put a circle of markers around area {area}[, one marker in {step}]',
        off: 'remove the circle of markers around area {area}[, one marker in {step}]',
      },
      SetMapAreaMarkerMagic: {
        on: 'put a magic circle around area {area}[, one marker in {step}]',
        off: 'remove the magic circle around area {area}[, one marker in {step}]',
      },
    },
    shortcuts: {
      bothWays: 'set the attitude of player {player} toward player {otherPlayer}: {stance}, both ways',
      unlockHouse: 'unlock for player {player} the building: {houseType}[, tribe: {tribe}]',
      unlockJob: 'unlock for player {player} the profession: {job}[, tribe: {tribe}]',
      unlockGood: 'unlock for player {player} the product: {good}[, tribe: {tribe}]',
    },
    time: {
      afterStart: 'after {seconds} of play',
      every: 'every {seconds}',
      pause: 'not more often than every {seconds}',
    },
    rule: {
      all: 'When {conditions}: {actions}. {ending}',
      any: 'When {conditions}: {actions}. {ending}',
      half: 'When at least half of these conditions hold: {conditions}; then {actions}. {ending}',
      none: 'When none of these conditions holds: {conditions}; then {actions}. {ending}',
      atStart: 'At the start of the game: {actions}. {ending}',
      onSwitch: 'As soon as it is switched on: {actions}. {ending}',
      afterTime: 'After {time} of play: {actions}. {ending}',
      afterTimeWhen: 'After {time} of play, when {conditions}: {actions}. {ending}',
      every: 'Every {time}: {actions}. {ending}',
      everyWhen: 'Every {time}, when {conditions}: {actions}. {ending}',
      pause: '{conditions}, not more often than every {time}',
      never: 'Never, as its conditions can never be met: {actions}. {ending}',
      empty: 'This rule does nothing yet.',
    },
    joiners: { and: ' and ', or: ' or ', list: '; ', next: '; then ' },
    endings: {
      once: 'Once.',
      repeat: 'Repeat.',
      repeatUnpaced: 'Repeat every {time} while the conditions hold.',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'wild',
      every: 'every player',
      quoted: '"{text}"',
      untagged: '{number} (everyone in no group, of every player)',
      point: '{x}, {y}',
      area: '{x}, {y} (range {range})',
      square: '{x}, {y} (half side {half})',
      hexes: counted('{count} hex', '{count} hexes'),
      minutes: '{minutes} min',
      seconds: '{seconds} s',
      minutesSeconds: '{minutes} min {seconds} s',
      largest: 'largest',
      rule: '#{number}',
      campaignMap: '{mission} of campaign {campaign}',
      noText: '(no text)',
      list: ', ',
      otherTraits: 'unknown ({mask})',
      none: 'none',
    },
    traits: {
      NEEDS_FROZEN: 'no needs',
      DOES_NOT_WORK: 'does not work and stays where it is left',
      PASSIVE: 'does not attack by itself and never flees',
      INVULNERABLE: 'immortal',
      NO_MESSAGES: 'no messages about it',
      NOT_CONTROLLABLE: "does not take the player's orders",
      JOB_LOCKED: 'cannot change its profession',
      IMPORTED: 'a marker above its head',
      UNLIMITED_WALK_RANGE: 'walks beyond the reach of signposts',
      WALKS_SLOWLY: 'walks at half pace',
      NO_JOB_EXPERIENCE: 'gains no experience',
      SHOES_DO_NOT_WEAR: 'shoes never wear out',
      HIDDEN_FROM_ANIMALS: 'animals do not attack it',
      GHOST: 'ghost (half transparent, leaves no body)',
      BLOW_RAISES_NO_ALARM: 'a blow on it alarms nobody of its side',
      SPAWNS_DEFENDING: 'a werewolf or weresnake starts defending',
      WALKS_FAST: 'walks faster',
      AGELESS: 'does not grow up',
      GLOWS: "a hero's glow",
      guard: 'guards its place',
      storyCharacter: 'story character',
    },
    animalTraits: {
      FIXED_WORK_CENTER: 'its range keeps its centre',
      NEVER_BREEDS: 'never breeds',
      NARROW_STAY_RANGE: 'stays close to its place',
      TAKES_NO_DAMAGE: 'blows take none of its health',
    },
    chests: {
      SOLDIERS: 'soldiers',
      TOWER: 'tower',
      CATAPULT: 'catapult',
      GOODS: 'goods',
      BUILDINGS_AND_PAPERS: 'buildings and papers',
      EMPTY: 'empty',
      POTIONS: 'potions',
      AMULETS: 'amulets',
      WOLVES: 'wolves',
      ARMOUR: 'armour',
      LIONS: 'lions',
    },
    categories: {
      flow: 'Time and rule flow',
      ending: 'Victory, defeat and campaign',
      players: 'Players and diplomacy',
      people: 'People and animals',
      places: 'Places and movement',
      vehicles: 'Vehicles and ships',
      buildings: 'Buildings',
      goods: 'Goods, tributes and discoveries',
      map: 'Map and terrain',
      messages: 'Messages, camera and briefings',
    },
    search: {
      kindWords: 'condition conditions action actions goal goals result results',
      goals: {
        True: 'always immediately',
        TimeGone: 'minutes timer countdown later',
        PlayerDied: 'defeated eliminated destroyed',
        DiplomacyState: 'alliance ally enemy war peace diplomacy',
        PlayerSeen: 'contact found',
        Population: 'population settlers',
        NumberOfSoldiers: 'army warriors troops',
        HumansDied: 'dead killed hero die',
        NumberOfHumansDied: 'losses fallen',
        FindPosByPlayersMapMoveable: 'arrive enter reach',
        FindPosByHumans: 'arrive enter reach escort',
        BuildHouses: 'built construct',
        PayTribute: 'payment price',
        NumberOfGoodsInArea: 'deliver bring collect',
        GoodProduceable: 'technology',
        IsMissionDone: 'finished completed',
      },
      results: {
        SetHumanX: 'warriors army reinforcements',
        SendHuman: 'march attack go',
        MoveHuman: 'teleport',
        MoveUnitsInArea: 'teleport',
        ExploreArea: 'uncover map',
        MissionWon: 'victory',
        MissionFailed: 'defeat',
        CreateTribute: 'payment price shop',
        AddGoodsToHouses: 'reward give',
        AddGoodsToAnyStock: 'reward give',
        EnableHouse: 'unlock technology',
        PlayCutscene: 'cutscene story text',
        SetDiplomacy: 'alliance war peace diplomacy',
        RemoveLandscape: 'open path boulder',
        StartEarthQuake: 'shake',
        InfoShowString: 'message caption',
      },
    },
  } satisfies RuleVocabulary,
} as const;
