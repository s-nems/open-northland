import type { EditorMessages } from '../eng/index.js';

/** `one` for the count 1, `many` for every other; German has no `few`. */
const counted = (one: string, many: string) => ({ one, few: many, many });

const hexes = (before: string, after: string) =>
  counted(`${before} {range} Hexfeld ${after}`, `${before} {range} Hexfelder ${after}`);

const SECOND = '[, feste zweite Zahl im Text: {second}]';

export const rules = {
  name: 'Regeln',
  summary: 'Was während der Partie geschieht und wie sie endet.',
  steps: {
    newRule: 'neue Regel',
    deleteRules: 'Regeln löschen ({count})',
    moveRule: 'Regel verschieben',
    label: 'Name der Regel',
    active: 'zu Beginn eingeschaltet',
    visible: 'in den Missionszielen zeigen',
    goalText: 'Text in den Missionszielen',
    require: 'nötige Bedingungen',
    skip: 'im Spiel auslassen',
    repeat: 'einmal / wiederholen',
    newCondition: 'neue Bedingung',
    newAction: 'neue Aktion',
    changeCondition: 'Bedingung ändern',
    changeAction: 'Aktion ändern',
    deleteCondition: 'Bedingung löschen',
    deleteAction: 'Aktion löschen',
    moveAction: 'Reihenfolge der Aktionen',
    newFolder: 'neuer Ordner',
    folderLabel: 'Name des Ordners',
    deletePlace: 'Ort löschen',
    deleteGroup: 'Gruppe löschen',
    deleteTribute: 'Tribut löschen',
    deleteSignal: 'Signal löschen',
    duplicateRule: 'Regel duplizieren',
    duplicateFolder: 'Ordner duplizieren',
    moveRules: 'Regeln in einen Ordner verschieben ({count})',
    activeRules: 'zu Beginn eingeschaltet ({count})',
    skipRules: 'im Spiel auslassen ({count})',
    replaceSeat: 'Spieler in den Feldern ändern ({count})',
    replacePlace: 'Punkt, Gebiet oder Gruppe ersetzen ({count})',
    shiftTimes: 'Zeiten verschieben ({count})',
    bothWays: 'in beide Richtungen',
    unlock: 'freischalten',
    ending: 'wie das Spiel endet',
  },
  vocabulary: {
    goals: {
      True: 'sofort (ohne Bedingung)',
      BuildVehicles: counted(
        'Spieler {player} besitzt mindestens {amount} Fahrzeug vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge in Gruppe {vehicles} kommen]',
        'Spieler {player} besitzt mindestens {amount} Fahrzeuge vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge in Gruppe {vehicles} kommen]',
      ),
      BuildHumans: counted(
        'Spieler {player} hat mindestens {amount} Menschen mit dem Beruf {job}[, wobei die gezählten Menschen in Gruppe {people} kommen]',
        'Spieler {player} hat mindestens {amount} Menschen mit dem Beruf {job}[, wobei die gezählten Menschen in Gruppe {people} kommen]',
      ),
      BuildHouses:
        'Spieler {player} hat mindestens {amount} × {houseType} (Baustellen zählen nicht)[, wobei die gezählten Gebäude in Gruppe {buildings} kommen]',
      GoodsInVehicles:
        'die Fahrzeuge aus Gruppe {vehicles} transportieren zusammen mindestens {amount} × {good}',
      GoodsInHouses:
        'die Gebäude aus Gruppe {buildings} haben zusammen mindestens {amount} × {good} auf Lager',
      GoodsGlobal: 'Spieler {player} hat mindestens {amount} × {good} auf Lager',
      FindPos: 'Spieler {player} hat Punkt {point} bereits erkundet',
      FindHumans: 'jemand aus Gruppe {people} steht auf Gelände, das Spieler {player} erkundet hat',
      FindVehicles: 'ein Fahrzeug aus Gruppe {vehicles} steht auf Gelände, das Spieler {player} erkundet hat',
      FindHouses: 'ein Gebäude aus Gruppe {buildings} steht auf Gelände, das Spieler {player} erkundet hat',
      FindPosByHumans: 'jemand aus Gruppe {people} ist im Gebiet {area}',
      FindPosByVehicles: 'ein Fahrzeug aus Gruppe {vehicles} ist im Gebiet {area}',
      FindHumansByHumans: hexes(
        'jemand aus Gruppe {people} ist höchstens',
        'von jemandem aus Gruppe {otherPeople} entfernt',
      ),
      FindHumansByVehicles: hexes(
        'ein Fahrzeug aus Gruppe {vehicles} ist höchstens',
        'von jemandem aus Gruppe {people} entfernt',
      ),
      FindVehiclesByVehicles: hexes(
        'ein Fahrzeug aus Gruppe {vehicles} ist höchstens',
        'von einem Fahrzeug aus Gruppe {otherVehicles} entfernt',
      ),
      FindHousesByHumans: hexes(
        'jemand aus Gruppe {people} ist höchstens',
        'von einem Gebäude aus Gruppe {buildings} entfernt',
      ),
      FindHousesByVehicles: hexes(
        'ein Fahrzeug aus Gruppe {vehicles} ist höchstens',
        'von einem Gebäude aus Gruppe {buildings} entfernt',
      ),
      HumansDied: 'in Gruppe {people} lebt niemand mehr',
      VehiclesDied: 'aus Gruppe {vehicles} ist kein Fahrzeug mehr übrig',
      HousesDied: 'aus Gruppe {buildings} steht kein Gebäude mehr',
      PlayerDied: 'Spieler {player} ist ausgeschieden',
      FindPosByPlayersMapMoveable: 'Spieler {player} hat jemanden im Gebiet {area} (Mensch bzw. Fahrzeug)',
      BuildHouseOnContinent:
        'Spieler {player} hat ein Gebäude vom Typ {houseType} auf derselben Landmasse wie Punkt {point} (Baustellen zählen nicht)',
      DiplomacyState: 'das Verhältnis von Spieler {player} zu Spieler {otherPlayer} ist {stance}',
      HumansWithHome: counted(
        'Spieler {player} hat mindestens {amount} Erwachsenen, der ein Zuhause hat',
        'Spieler {player} hat mindestens {amount} Erwachsene, die ein Zuhause haben',
      ),
      NumberOfSoldiers: counted(
        'Spieler {player} hat mindestens {amount} Soldaten',
        'Spieler {player} hat mindestens {amount} Soldaten',
      ),
      DetectGuide: 'Spieler {player} hat einen Wegweiser im Gebiet {area}',
      TimeGone: 'seit diese Regel eingeschaltet wurde, sind {seconds} vergangen',
      CheckMission: 'die Bedingungen von Regel {rule} sind gerade erfüllt',
      PayTribute: 'Tribut {tribute} ist gezahlt',
      Population: counted(
        'Spieler {player} hat mindestens {amount} Einwohner',
        'Spieler {player} hat mindestens {amount} Einwohner',
      ),
      PlayerSeen: 'Spieler {player} hat Spieler {otherPlayer} bereits getroffen',
      IsHumanInVehicle: 'alle aus Gruppe {people} sind an Bord eines Fahrzeugs aus Gruppe {vehicles}',
      FindHumansByPlayersMM: hexes(
        'ein Mensch bzw. Fahrzeug von Spieler {player} ist höchstens',
        'von jemandem aus Gruppe {people} entfernt',
      ),
      SoldiersDied: counted(
        'mindestens {amount} Soldat von Spieler {player} ist bereits gefallen',
        'mindestens {amount} Soldaten von Spieler {player} sind bereits gefallen',
      ),
      AnimalsDied: 'in Gruppe {animals} lebt kein Tier mehr',
      PlayerAttackedByPlayer: 'Spieler {player} hat bereits jemanden von Spieler {otherPlayer} verletzt',
      JobEnabled: 'Spieler {player} hat den Beruf {job} entdeckt[ (Stamm: {tribe})]',
      GoodProduceable: 'Spieler {player} kann die Ware {good} herstellen[ (Stamm: {tribe})]',
      NumberOfHumansDied: counted(
        'mindestens {amount} Mensch von Spieler {player} ist bereits gestorben',
        'mindestens {amount} Menschen von Spieler {player} sind bereits gestorben',
      ),
      FindAnimals: 'ein Tier aus Gruppe {animals} steht auf Gelände, das Spieler {player} erkundet hat',
      NumberOfGoodsTraded: counted(
        'die Händler von Spieler {player} haben von Spieler {otherPlayer} bereits mindestens {amount} Stück Ware erhandelt',
        'die Händler von Spieler {player} haben von Spieler {otherPlayer} bereits mindestens {amount} Stück Ware erhandelt',
      ),
      HumanAttachedToWorkHouse: counted(
        'Spieler {player} hat mindestens {amount} Menschen mit dem Beruf {job}, der einen Arbeitsplatz hat',
        'Spieler {player} hat mindestens {amount} Menschen mit dem Beruf {job}, die einen Arbeitsplatz haben',
      ),
      CheckNumberOfWildAnimals: counted(
        'auf der Karte lebt mindestens {amount} Tier der Art {tribe} in freier Wildbahn',
        'auf der Karte leben mindestens {amount} Tiere der Art {tribe} in freier Wildbahn',
      ),
      RandomTimeGone:
        'seit diese Regel eingeschaltet wurde, ist eine zufällige Zeit (von {half} bis knapp unter {seconds}) vergangen',
      IfMissionIsActive: 'Regel {rule} ist eingeschaltet (wartet auf ihre Bedingungen)',
      NumberOfAnimals: {
        seat: counted(
          'Spieler {player} besitzt mindestens {amount} Tier der Art {tribe}',
          'Spieler {player} besitzt mindestens {amount} Tiere der Art {tribe}',
        ),
        wild: counted(
          'auf der Karte lebt mindestens {amount} Tier der Art {tribe} in freier Wildbahn',
          'auf der Karte leben mindestens {amount} Tiere der Art {tribe} in freier Wildbahn',
        ),
      },
      NumberOfHumansKilled: counted(
        'Spieler {player} hat bereits mindestens {amount} Menschen getötet',
        'Spieler {player} hat bereits mindestens {amount} Menschen getötet',
      ),
      HumanIsOnContinent: 'jemand aus Gruppe {people} ist auf derselben Landmasse wie Punkt {point}',
      IsMissionDone: 'Regel {rule} wurde bereits ausgeführt',
      NumberOfSoldiersNearPos: counted(
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Soldaten (ohne Helden)',
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Soldaten (ohne Helden)',
      ),
      NumberOfCivilainsNearPos: counted(
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Zivilisten (ohne Helden)',
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Zivilisten (ohne Helden)',
      ),
      ChestNearPos: 'im Gebiet {area} liegt eine ungeöffnete Kiste',
      NumberOfGoodsInArea:
        'im Gebiet {area} gibt es mindestens {amount} × {good} (es zählen der Boden sowie der Vorrat der Gebäude von Spieler {player})',
      NumberOfHousesInArea:
        'Spieler {player} hat im Gebiet {area} mindestens {amount} × {houseType} (Baustellen zählen nicht)',
      NumberOfGoodsInHousesInArea:
        'die Gebäude von Spieler {player} im Gebiet {area} haben zusammen mindestens {amount} × {good} auf Lager',
      NumberOfVehiclesInArea: counted(
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Fahrzeug vom Typ {vehicleType}',
        'Spieler {player} hat im Gebiet {area} mindestens {amount} Fahrzeuge vom Typ {vehicleType}',
      ),
      NumberOfAnimalsInArea: {
        seat: counted(
          'Spieler {player} hat im Gebiet {area} mindestens {amount} Tier der Art {tribe}',
          'Spieler {player} hat im Gebiet {area} mindestens {amount} Tiere der Art {tribe}',
        ),
        wild: counted(
          'im Gebiet {area} lebt mindestens {amount} Tier der Art {tribe} in freier Wildbahn',
          'im Gebiet {area} leben mindestens {amount} Tiere der Art {tribe} in freier Wildbahn',
        ),
      },
      CheckHumanJob: 'jemand aus Gruppe {people} hat den Beruf {job}',
      NumberOfGoodsInVehiclesInArea:
        'die Fahrzeuge vom Typ {vehicleType} von Spieler {player} im Gebiet {area} transportieren zusammen mindestens {amount} × {good}',
      IsAnyLandscapeOnPoint: 'am Punkt {point} steht ein Objekt',
      IsLandscapePlayer10ConstructionSignOnPoint:
        'am Punkt {point} steht ein Bauschild von Spieler 10 (das Spiel prüft das nicht)',
    },
    results: {
      None: 'tu nichts',
      SetHuman:
        'Spieler {player} erhält: {job} am Punkt {point}[, Stamm: {tribe}][, Gruppe: {people}][, Verhalten: {behaviour}]',
      SetVehicle: {
        on: 'Spieler {player} erhält: {vehicleType} mit Kommandanten am Punkt {point}[, Stamm: {tribe}][, Gruppe: {vehicles}]',
        off: 'Spieler {player} erhält: {vehicleType} am Punkt {point}[, Stamm: {tribe}][, Gruppe: {vehicles}]',
      },
      SetHouse: {
        on: 'Spieler {player} erhält: {house} in der Nähe von Punkt {point}[, Gruppe: {buildings}]',
        off: 'Spieler {player} erhält: {house} in der Nähe von Punkt {point}, als Baustelle[, Gruppe: {buildings}]',
      },
      SetLandscape: {
        place: 'setze Objekt {landscape} am Punkt {point}[, Größe {level}]',
        force: 'setze Objekt {landscape} am Punkt {point}[, Größe {level}], auch auf belegten Boden',
        clear: 'entferne das Objekt am Punkt {point} (Größe 0)',
      },
      RemoveHumans:
        'die Menschen aus Gruppe {people} verschwinden von der Karte (werden nicht als getötet gezählt)',
      RemoveVehicles: 'die Fahrzeuge aus Gruppe {vehicles} verschwinden von der Karte',
      RemoveHouses: 'die Gebäude aus Gruppe {buildings} verschwinden von der Karte',
      RemoveLandscape: 'entferne das Objekt am Punkt {point}',
      PlayCutscene: {
        on: 'zeige die Einleitung {page} (das Missionsbuch öffnet sich künftig dort)',
        off: 'zeige die Einleitung {page}',
      },
      ActivateMission: 'schalte Regel {rule} ein',
      DeactivateMission: 'schalte Regel {rule} aus',
      MissionWon: 'Spieler {player} gewinnt',
      MissionFailed: 'Spieler {player} verliert',
      AllowMap: 'schalte Karte {map} frei',
      CloseMap: 'sperre Karte {map} (das Spiel führt das nicht aus)',
      ExploreArea: {
        area: 'decke das Gebiet {area} für Spieler {player} auf',
        wholeMap: 'decke die ganze Karte für Spieler {player} auf',
      },
      Exit: 'beende die Karte',
      SetExternalFlag: {
        on: 'sende Signal {signal} an den Computer von Spieler {player}',
        off: 'nimm Signal {signal} für den Computer von Spieler {player} zurück',
      },
      SetDiplomacy: 'setze das Verhältnis von Spieler {player} zu Spieler {otherPlayer} auf {stance}',
      SetVisible: {
        on: 'zeige Regel {rule} in den Missionszielen',
        off: 'blende Regel {rule} in den Missionszielen aus',
      },
      ChangeHumanPlayerId: 'Spieler {player} übernimmt Gruppe {people}',
      ChangePlayerPlayerId: 'Spieler {otherPlayer} übernimmt alles von Spieler {player}',
      SendHuman: 'schicke Gruppe {people} zum Punkt {point}',
      SendVehicle: 'schicke die Fahrzeuge aus Gruppe {vehicles} zum Punkt {point}',
      DockVehicle: 'die Schiffe aus Gruppe {vehicles} legen am Ufer beim Punkt {point} an',
      PlaySound: 'spiele Geräusch {sound} am Punkt {point} ab',
      CreateTribute:
        'fordere Tribut {tribute} von Spieler {player} für Spieler {otherPlayer}, Beschreibung: {text}',
      AddTributeGoods: 'füge dem Tribut {tribute} hinzu: {amount} × {good}',
      AllowJob: 'hebe für Spieler {player} das Kartenverbot auf, Beruf: {job}[, Stamm: {tribe}]',
      AllowHouse: 'hebe für Spieler {player} das Kartenverbot auf, Gebäude: {houseType}[, Stamm: {tribe}]',
      AddGoodsToHouses: 'bringe in die Gebäude aus Gruppe {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'wechsle zur Unterkarte {map}',
        separate: 'wechsle zur Karte {map}',
      },
      EndSubMission: 'kehre zur Hauptkarte zurück',
      ChangeVehiclesPlayerId:
        'Spieler {player} übernimmt die Fahrzeuge aus Gruppe {vehicles}, während die Besatzungen ihren Besitzer behalten',
      ChangeHousesPlayerId: 'Spieler {player} übernimmt die Gebäude aus Gruppe {buildings}',
      SetImportHumanFlag: {
        on: 'zeige die Markierung über den Köpfen der Menschen aus Gruppe {people}',
        off: 'blende die Markierung über den Köpfen der Menschen aus Gruppe {people} aus',
      },
      EnableJob: 'Spieler {player} erhält die Entdeckung des Berufs: {job}[, Stamm: {tribe}]',
      EnableHouse: 'Spieler {player} erhält die Entdeckung des Gebäudes: {houseType}[, Stamm: {tribe}]',
      DisableAll: 'schalte alle Regeln aus',
      AddGoodsToVehicle: 'lade auf die Fahrzeuge aus Gruppe {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'bringe in die Lager von Spieler {player}: {amount} × {good}',
      AllowGood: 'hebe für Spieler {player} das Kartenverbot auf, Produkt: {good}[, Stamm: {tribe}]',
      EnableGood: 'Spieler {player} erhält die Entdeckung des Produkts: {good}[, Stamm: {tribe}]',
      ChangePlayerIdInArea:
        'Spieler {otherPlayer} übernimmt alles, was Spieler {player} im Gebiet {area} hat',
      SetDiplomacyNotChangeableFlag: {
        on: 'sperre Änderungen des Verhältnisses zwischen den Spielern {player} und {otherPlayer}',
        off: 'gib Änderungen des Verhältnisses zwischen den Spielern {player} und {otherPlayer} frei',
      },
      RemoveFXWaveLandscapeInArea: 'entferne die Wellen aus dem Gebiet {area}',
      '1 Open/0 CloseWallGate': {
        on: 'öffne das Tor von Spieler {player} am Punkt {point}',
        off: 'schließe das Tor von Spieler {player} am Punkt {point}',
      },
      'Mission quit and play video': 'beende die Karte und spiele Film {film} ab',
      SetPlayerBehaviourFlag: {
        on: 'die Menschen, die Spieler {player} jetzt auf der Karte hat, erhalten das Verhalten: {behaviour}',
        off: 'die Menschen, die Spieler {player} jetzt auf der Karte hat, verlieren das Verhalten: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'Gruppe {people} erhält das Verhalten: {behaviour}',
        off: 'Gruppe {people} verliert das Verhalten: {behaviour}',
      },
      SetRandomChestOnRandomPos:
        'stelle eine Kiste an eine zufällige Stelle der Karte, Inhalt, eines davon: {chestKinds}',
      RemoveHumansNearPos: 'entferne alle Menschen aus dem Gebiet {area}',
      StopHumanByPlayerId: 'halte alle Menschen von Spieler {player} an, die unterwegs sind',
      SetAnimal:
        'am Punkt {point} erscheint ein Tier: {tribe}[, Besitzer: Spieler {player}][, Gruppe: {animals}][, Alter: {job}][, Verhalten: {behaviour}]',
      RemoveAnimals: 'die Tiergruppe {animals} verschwindet von der Karte',
      ChangeHumanObjectIdInArea: 'die Leute von Spieler {player} im Gebiet {area} kommen in Gruppe {people}',
      HealHumansInArea: 'heile alle im Gebiet {area}',
      ClearTribute: 'ziehe Tribut {tribute} zurück',
      SetGuiMarker: 'setze Markierung {marker} am Punkt {point}',
      SetHumanName: 'die erste Person aus Gruppe {people} erhält den Namen {text}',
      SetWeather: {
        rain: 'setze das Wetter im Quadrat {square}: Regen, Stärke {density}',
        snow: 'setze das Wetter im Quadrat {square}: Schnee, Stärke {density}',
        clear: 'setze das Wetter im Quadrat {square}: weder Regen noch Schnee',
      },
      StartEarthQuake: 'löse ein Erdbeben aus, das {seconds} dauert',
      SelectHuman: {
        on: 'folge der ersten Person aus Gruppe {people} mit der Kamera, ohne sie auszuwählen',
        off: 'wähle die erste Person aus Gruppe {people} aus und folge ihr mit der Kamera',
      },
      AddGoodsToMapArea: {
        on: 'verteile im Gebiet {area}: {amount} × {good}, zuerst in die Gebäude von Spieler {player}',
        off: 'verteile im Gebiet {area}: {amount} × {good}',
      },
      RemoveGoodsFromMapArea: {
        on: 'entferne aus dem Gebiet {area}: {amount} × {good}, zuerst aus dem Vorrat der Gebäude von Spieler {player}',
        off: 'entferne aus dem Gebiet {area}: {amount} × {good}',
      },
      ChangeMissionIdOfHumanInRange:
        'die Leute von Spieler {player} im Gebiet {area} kommen in Gruppe {people}',
      ChangeMissionIdOfPlayer: 'alle Leute von Spieler {player} kommen in Gruppe {people}',
      SetVertexColor: 'färbe den Boden im Gebiet {area}, Farbton: {tint}',
      RemoveLandscapesInArea: 'entferne alle Objekte aus dem Gebiet {area}',
      MoveUnitsInArea:
        'versetze die Menschen und Fahrzeuge von Spieler {player} aus dem Gebiet {area} sofort zum Punkt {destination}, ohne den Weg zurückzulegen, höchstens: Menschen {mostPeople}, Fahrzeuge {mostVehicles}',
      SetHouseExtensionLevel:
        'baue die Gebäude aus Gruppe {buildings} auf Stufe {level} um (Arbeiter, Bewohner und Vorrat gehen verloren)',
      InfoClear: {
        seat: 'lösche für Spieler {player} die Infozeile {line}',
        every: 'lösche für alle Spieler die Infozeile {line}',
      },
      InfoShowString: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text}',
        every: 'jeder Spieler sieht in Infozeile {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: `Spieler {player} sieht in Infozeile {line}: {text} mit der aktuellen Menge der Ware {good} im Gebiet {area}${SECOND}`,
        every: `jeder Spieler sieht in Infozeile {line}: {text} mit der aktuellen Menge der Ware {good} im Gebiet {area}${SECOND}`,
      },
      InfoCountHousesInArea: {
        seat: `Spieler {player} sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Gebäude vom Typ {houseType} im Gebiet {area}${SECOND}`,
        every: `jeder Spieler sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Gebäude vom Typ {houseType} im Gebiet {area}${SECOND}`,
      },
      InfoCountHumenInArea: {
        seat: `Spieler {player} sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Menschen im Gebiet {area}${SECOND}`,
        every: `jeder Spieler sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Menschen im Gebiet {area}${SECOND}`,
      },
      InfoCountSoldiersInArea: {
        seat: `Spieler {player} sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Soldaten im Gebiet {area}${SECOND}`,
        every: `jeder Spieler sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Soldaten im Gebiet {area}${SECOND}`,
      },
      InfoCountAnimalsInArea: {
        seat: `Spieler {player} sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Tiere der Art {tribe} im Gebiet {area}${SECOND}`,
        every: `jeder Spieler sieht in Infozeile {line}: {text} mit der aktuellen Anzahl der Tiere der Art {tribe} im Gebiet {area}${SECOND}`,
      },
      RemoveFXSmokeLandscapeInArea: 'entferne den Rauch aus dem Gebiet {area}',
      ChangeAnimalPlayerIdInArea: {
        seats:
          'Spieler {otherPlayer} übernimmt die Tiere von Spieler {player} im Gebiet {area}: höchstens {amount} × {tribe}',
        fromWild:
          'Spieler {otherPlayer} zähmt die wilden Tiere im Gebiet {area}: höchstens {amount} × {tribe}',
        toWild: 'die Tiere von Spieler {player} im Gebiet {area} werden wild: höchstens {amount} × {tribe}',
      },
      RemoveHPsOfHousesInArea: counted(
        'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkt ab',
        'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab',
      ),
      RemoveBlockerLandscapeInArea: 'entferne die unsichtbaren Sperren aus dem Gebiet {area}',
      RemoveFX1LandscapeInArea: 'entferne Nebel und Wasserfälle aus dem Gebiet {area}',
      RemoveFX2LandscapeInArea: 'entferne Feuer und Rauch aus dem Gebiet {area}',
      SetCameraPosition: 'bewege die Kamera zum Punkt {point}',
      SetHumanX:
        'Spieler {player} erhält: {amount} × {job} am Punkt {point}[, Stamm: {tribe}][, Gruppe: {people}][, Verhalten: {behaviour}]',
      RemoveHPsOfHousesInAreaX: counted(
        'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkt ab, außer Gruppe {buildings}',
        'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab, außer Gruppe {buildings}',
      ),
      SetHouseOverlayState: {
        on: 'zeige Overlay {slot} an den Gebäuden aus Gruppe {buildings}',
        off: 'blende Overlay {slot} an den Gebäuden aus Gruppe {buildings} aus',
      },
      AttachHumanToVehicle: 'bringe Gruppe {people} an Bord eines Fahrzeugs aus Gruppe {vehicles}',
      DetachHumanFromVehicle: 'Gruppe {people} steigt aus ihrem Fahrzeug aus',
      SetHouseBuildForbiddenArea: {
        on: 'verbiete das Bauen im Gebiet {area}',
        off: 'erlaube das Bauen im Gebiet {area}',
      },
      MoveHuman: counted(
        'versetze höchstens {most} Person aus Gruppe {people} sofort zum Punkt {point}, ohne den Weg zurückzulegen',
        'versetze höchstens {most} Personen aus Gruppe {people} sofort zum Punkt {point}, ohne den Weg zurückzulegen',
      ),
      SetHouseBehaviourFlag: {
        shielded: 'die Gebäude aus Gruppe {buildings} werden unzerstörbar',
        exposed: 'die Gebäude aus Gruppe {buildings} werden zerstörbar',
        otherOn: 'die Gebäude aus Gruppe {buildings} erhalten die unbekannte Eigenschaft Nr. {bit}',
        otherOff: 'die Gebäude aus Gruppe {buildings} verlieren die unbekannte Eigenschaft Nr. {bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        'die Fahrzeuge von Spieler {player} im Gebiet {area} kommen in Gruppe {vehicles}',
      RemoveVehiclesWithMissionId: {
        on: counted(
          'entferne höchstens {most} Fahrzeug aus Gruppe {vehicles} samt Besatzung',
          'entferne höchstens {most} Fahrzeuge aus Gruppe {vehicles} samt Besatzungen',
        ),
        off: counted(
          'entferne höchstens {most} Fahrzeug aus Gruppe {vehicles}',
          'entferne höchstens {most} Fahrzeuge aus Gruppe {vehicles}',
        ),
      },
      SetImportLandscapeMarker: {
        on: 'setze ein Story-Zeichen am Punkt {point}',
        off: 'entferne die Story-Zeichen vom Punkt {point}',
      },
      SetVertexColorOnLand: 'färbe nur das Land (ohne Wasser) im Gebiet {area}, Farbton: {tint}',
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'die Fahrzeuge von Spieler {player} auf derselben Landmasse wie Punkt {point} kommen in Gruppe {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'die Fahrzeuge aus Gruppe {vehicles} wechseln in Gruppe {toVehicles}',
        leave: 'die Fahrzeuge aus Gruppe {vehicles} verlassen ihre Gruppe',
      },
      SetRandomChestOnPosition:
        'stelle eine Kiste in die Nähe von Punkt {point}, Inhalt, eines davon: {chestKinds}',
      SetMapAreaMarker: {
        on: 'umgib das Gebiet {area} mit einem Ring aus Markierungen[, alle {step} Schritte eine Markierung]',
        off: 'entferne den Ring aus Markierungen um das Gebiet {area}[, alle {step} Schritte eine Markierung]',
      },
      SetMapAreaMarkerMagic: {
        on: 'umgib das Gebiet {area} mit einem magischen Ring[, alle {step} Schritte eine Markierung]',
        off: 'entferne den magischen Ring um das Gebiet {area}[, alle {step} Schritte eine Markierung]',
      },
    },
    shortcuts: {
      bothWays:
        'setze das Verhältnis von Spieler {player} zu Spieler {otherPlayer} auf {stance}, in beide Richtungen',
      unlockHouse: 'schalte für Spieler {player} das Gebäude frei: {houseType}[, Stamm: {tribe}]',
      unlockJob: 'schalte für Spieler {player} den Beruf frei: {job}[, Stamm: {tribe}]',
      unlockGood: 'schalte für Spieler {player} das Produkt frei: {good}[, Stamm: {tribe}]',
    },
    time: {
      afterStart: 'seit Spielbeginn sind {seconds} vergangen',
      every: 'alle {seconds}',
      pause: 'höchstens alle {seconds} einmal',
    },
    rule: {
      all: 'Wenn Folgendes gilt: {conditions}. Dann: {actions}. {ending}',
      any: 'Wenn Folgendes gilt: {conditions}. Dann: {actions}. {ending}',
      half: 'Wenn mindestens die Hälfte dieser Bedingungen erfüllt ist: {conditions}. Dann: {actions}. {ending}',
      none: 'Wenn keine dieser Bedingungen erfüllt ist: {conditions}. Dann: {actions}. {ending}',
      atStart: 'Zu Spielbeginn: {actions}. {ending}',
      onSwitch: 'Sofort nach dem Einschalten: {actions}. {ending}',
      afterTime: 'Nach {time} Spielzeit: {actions}. {ending}',
      afterTimeWhen: 'Nach {time} Spielzeit, wenn Folgendes gilt: {conditions}. Dann: {actions}. {ending}',
      every: 'Alle {time}: {actions}. {ending}',
      everyWhen: 'Alle {time}, wenn Folgendes gilt: {conditions}. Dann: {actions}. {ending}',
      pause: '{conditions}, höchstens alle {time} einmal',
      never: 'Nie, denn die Bedingungen dieser Regel können nie erfüllt werden: {actions}.',
      empty: 'Diese Regel bewirkt noch nichts.',
    },
    joiners: { and: ' und ', or: ' oder ', list: '; ', next: '; ' },
    endings: {
      once: 'Einmal.',
      repeat: 'Wiederholen.',
      repeatUnpaced: 'Alle {time} wiederholen, solange die Bedingungen erfüllt sind.',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'wild',
      every: 'alle Spieler',
      quoted: '„{text}“',
      untagged: '{number} (alle ohne Gruppe, bei allen Spielern)',
      point: '{x}, {y}',
      area: '{x}, {y} (Reichweite {range})',
      square: '{x}, {y} (halbe Seitenlänge {half})',
      hexes: counted('{count} Hexfeld', '{count} Hexfelder'),
      minutes: '{minutes} Min.',
      seconds: '{seconds} s',
      minutesSeconds: '{minutes} Min. {seconds} s',
      largest: 'maximal',
      rule: '#{number}',
      campaignMap: '{mission} aus Kampagne {campaign}',
      noText: '(kein Text)',
      list: ', ',
      otherTraits: 'unbekannt ({mask})',
      none: 'keine',
    },
    traits: {
      NEEDS_FROZEN: 'keine Bedürfnisse',
      DOES_NOT_WORK: 'arbeitet nicht und streift nicht umher',
      PASSIVE: 'greift nicht von selbst an und flieht nie',
      INVULNERABLE: 'unsterblich',
      NO_MESSAGES: 'löst keine Meldungen aus',
      NOT_CONTROLLABLE: 'nimmt keine Befehle des Spielers an',
      JOB_LOCKED: 'kann den Beruf nicht wechseln',
      IMPORTED: 'Markierung über dem Kopf',
      UNLIMITED_WALK_RANGE: 'läuft auch außerhalb der Wegweiserreichweite',
      WALKS_SLOWLY: 'läuft halb so schnell',
      NO_JOB_EXPERIENCE: 'sammelt keine Erfahrung',
      SHOES_DO_NOT_WEAR: 'Schuhe nutzen sich nicht ab',
      HIDDEN_FROM_ANIMALS: 'wird von Tieren nicht angegriffen',
      GHOST: 'Geist (halb durchsichtig, hinterlässt keine Leiche)',
      BLOW_RAISES_NO_ALARM: 'Treffer alarmieren niemanden auf seiner Seite',
      SPAWNS_DEFENDING: 'ein Werwolf oder Schlangenmensch beginnt in Verteidigung',
      WALKS_FAST: 'läuft schneller',
      AGELESS: 'wird nicht erwachsen',
      GLOWS: 'Heldenschein',
      guard: 'bewacht seine Position',
      storyCharacter: 'Story-Figur',
    },
    animalTraits: {
      FIXED_WORK_CENTER: 'sein Revier verschiebt sich nicht',
      NEVER_BREEDS: 'vermehrt sich nie',
      NARROW_STAY_RANGE: 'bleibt nah an seinem Platz',
      TAKES_NO_DAMAGE: 'Treffer kosten keine Lebenspunkte',
    },
    chests: {
      SOLDIERS: 'Soldaten',
      TOWER: 'Turm',
      CATAPULT: 'Katapult',
      GOODS: 'Waren',
      BUILDINGS_AND_PAPERS: 'Gebäude und Briefe',
      EMPTY: 'leer',
      POTIONS: 'Tränke',
      AMULETS: 'Amulette',
      WOLVES: 'Wölfe',
      ARMOUR: 'Rüstungen',
      LIONS: 'Löwen',
    },
    categories: {
      flow: 'Zeit und Regelablauf',
      ending: 'Sieg, Niederlage und Kampagne',
      players: 'Spieler und Diplomatie',
      people: 'Menschen und Tiere',
      places: 'Orte und Bewegung',
      vehicles: 'Fahrzeuge und Schiffe',
      buildings: 'Gebäude',
      goods: 'Waren, Tribute und Entdeckungen',
      map: 'Karte und Gelände',
      messages: 'Meldungen, Kamera und Einleitungen',
    },
    search: {
      kindWords: 'Bedingung Bedingungen Aktion Aktionen Ziel Ziele Ergebnis Ergebnisse',
      goals: {
        True: 'immer sofort gleich',
        TimeGone: 'Minuten Zeit Timer Countdown später Zeitlimit',
        PlayerDied: 'besiegt vernichtet eliminiert',
        DiplomacyState: 'Bündnis Verbündeter Feind Krieg Frieden Diplomatie',
        PlayerSeen: 'Kontakt gefunden begegnet',
        Population: 'Bevölkerung Siedler',
        NumberOfSoldiers: 'Armee Krieger Truppen Heer',
        HumansDied: 'tot getötet stirbt Tod Held',
        NumberOfHumansDied: 'Verluste gefallen Tote',
        FindPosByPlayersMapMoveable: 'ankommen erreichen betreten',
        FindPosByHumans: 'ankommen erreichen betreten Eskorte begleiten',
        BuildHouses: 'gebaut bauen errichtet',
        PayTribute: 'Zahlung Preis bezahlen',
        NumberOfGoodsInArea: 'liefern bringen sammeln',
        GoodProduceable: 'Technologie produzieren',
        IsMissionDone: 'erledigt abgeschlossen fertig',
      },
      results: {
        SetHumanX: 'Krieger Armee Truppen Verstärkung',
        SendHuman: 'Marsch angreifen Angriff gehen',
        MoveHuman: 'teleportieren Teleport',
        MoveUnitsInArea: 'teleportieren Teleport',
        ExploreArea: 'enthüllen Karte Nebel',
        MissionWon: 'Sieg gewonnen',
        MissionFailed: 'Niederlage verloren',
        CreateTribute: 'Zahlung Preis Laden Shop',
        AddGoodsToHouses: 'Belohnung geben schenken',
        AddGoodsToAnyStock: 'Belohnung geben schenken',
        EnableHouse: 'freischalten Technologie',
        PlayCutscene: 'Zwischensequenz Geschichte Text Briefing Auftrag Missionsbesprechung',
        SetDiplomacy: 'Bündnis Krieg Frieden Diplomatie',
        RemoveLandscape: 'Weg öffnen Felsen Durchgang',
        StartEarthQuake: 'beben erschüttern',
        InfoShowString: 'Nachricht Anzeige Bildschirmtext',
      },
    },
  },
} as const satisfies EditorMessages['rules'];
