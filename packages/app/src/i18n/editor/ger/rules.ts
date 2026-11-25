import type { EditorMessages } from '../eng/index.js';

const hexes = (before: string, after: string) => ({
  one: `${before} {range} Hexfeld ${after}`,
  few: `${before} {range} Hexfelder ${after}`,
  many: `${before} {range} Hexfelder ${after}`,
});

export const rules = {
  name: 'Regeln',
  summary: 'Was während der Partie geschieht und wie sie endet.',
  vocabulary: {
    goals: {
      True: 'sofort (ohne Bedingung)',
      BuildVehicles:
        'Spieler {player} besitzt mindestens {amount} × {vehicleType}[, und alle kommen in Gruppe {vehicles}]',
      BuildHumans: 'Spieler {player} hat mindestens {amount} × {job}[, und alle kommen in Gruppe {people}]',
      BuildHouses:
        'Spieler {player} hat mindestens {amount} × {houseType} (ohne Baustellen)[, und alle kommen in Gruppe {buildings}]',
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
      FindPosByPlayersMapMoveable: 'Spieler {player} hat einen Menschen oder ein Fahrzeug im Gebiet {area}',
      BuildHouseOnContinent:
        'Spieler {player} hat auf der Landmasse von Punkt {point}: {houseType} (ohne Baustellen)',
      DiplomacyState: 'das Verhältnis von Spieler {player} zu Spieler {otherPlayer} ist {stance}',
      HumansWithHome: {
        one: 'Spieler {player} hat mindestens {amount} Erwachsenen, der ein Zuhause hat',
        few: 'Spieler {player} hat mindestens {amount} Erwachsene, die ein Zuhause haben',
        many: 'Spieler {player} hat mindestens {amount} Erwachsene, die ein Zuhause haben',
      },
      NumberOfSoldiers: {
        one: 'Spieler {player} hat mindestens {amount} Soldaten',
        few: 'Spieler {player} hat mindestens {amount} Soldaten',
        many: 'Spieler {player} hat mindestens {amount} Soldaten',
      },
      DetectGuide: 'Spieler {player} hat einen Wegweiser im Gebiet {area}',
      TimeGone: 'seit diese Regel eingeschaltet wurde, sind {seconds} vergangen',
      CheckMission: 'die Bedingungen von Regel {rule} sind gerade erfüllt',
      PayTribute: 'Tribut {tribute} ist gezahlt',
      Population: {
        one: 'Spieler {player} hat mindestens {amount} Einwohner',
        few: 'Spieler {player} hat mindestens {amount} Einwohner',
        many: 'Spieler {player} hat mindestens {amount} Einwohner',
      },
      PlayerSeen: 'Spieler {player} hat Spieler {otherPlayer} bereits getroffen',
      IsHumanInVehicle: 'alle aus Gruppe {people} sind an Bord eines Fahrzeugs aus Gruppe {vehicles}',
      FindHumansByPlayersMM: hexes(
        'ein Mensch oder Fahrzeug von Spieler {player} ist höchstens',
        'von jemandem aus Gruppe {people} entfernt',
      ),
      SoldiersDied: {
        one: 'mindestens {amount} Soldat von Spieler {player} ist bereits gefallen',
        few: 'mindestens {amount} Soldaten von Spieler {player} sind bereits gefallen',
        many: 'mindestens {amount} Soldaten von Spieler {player} sind bereits gefallen',
      },
      AnimalsDied: 'in Gruppe {animals} lebt kein Tier mehr',
      PlayerAttackedByPlayer: 'Spieler {player} hat bereits jemanden von Spieler {otherPlayer} verletzt',
      JobEnabled: 'Spieler {player} hat den Beruf entdeckt: {job}[, Stamm: {tribe}]',
      GoodProduceable: 'Spieler {player} kann herstellen: {good}[, Stamm: {tribe}]',
      NumberOfHumansDied: {
        one: 'mindestens {amount} Mensch von Spieler {player} ist bereits gestorben',
        few: 'mindestens {amount} Menschen von Spieler {player} sind bereits gestorben',
        many: 'mindestens {amount} Menschen von Spieler {player} sind bereits gestorben',
      },
      FindAnimals: 'ein Tier aus Gruppe {animals} steht auf Gelände, das Spieler {player} erkundet hat',
      NumberOfGoodsTraded: {
        one: 'die Händler von Spieler {player} haben von Spieler {otherPlayer} bereits mindestens {amount} Stück Ware erhandelt',
        few: 'die Händler von Spieler {player} haben von Spieler {otherPlayer} bereits mindestens {amount} Stück Ware erhandelt',
        many: 'die Händler von Spieler {player} haben von Spieler {otherPlayer} bereits mindestens {amount} Stück Ware erhandelt',
      },
      HumanAttachedToWorkHouse: 'Spieler {player} hat mindestens {amount} × {job} mit Arbeitsplatz',
      CheckNumberOfWildAnimals: 'auf der Karte leben mindestens {amount} × {tribe} in freier Wildbahn',
      RandomTimeGone:
        'seit diese Regel eingeschaltet wurde, ist eine zufällige Zeit zwischen {half} und {seconds} vergangen',
      IfMissionIsActive: 'Regel {rule} ist eingeschaltet und wartet auf ihre Bedingungen',
      NumberOfAnimals: {
        seat: 'Spieler {player} besitzt mindestens {amount} × {tribe}',
        wild: 'auf der Karte leben mindestens {amount} × {tribe} in freier Wildbahn',
      },
      NumberOfHumansKilled: {
        one: 'Spieler {player} hat bereits mindestens {amount} Menschen getötet',
        few: 'Spieler {player} hat bereits mindestens {amount} Menschen getötet',
        many: 'Spieler {player} hat bereits mindestens {amount} Menschen getötet',
      },
      HumanIsOnContinent: 'jemand aus Gruppe {people} ist auf derselben Landmasse wie Punkt {point}',
      IsMissionDone: 'Regel {rule} wurde bereits ausgeführt',
      NumberOfSoldiersNearPos: {
        one: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Soldaten (ohne Helden)',
        few: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Soldaten (ohne Helden)',
        many: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Soldaten (ohne Helden)',
      },
      NumberOfCivilainsNearPos: {
        one: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Zivilisten (ohne Helden)',
        few: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Zivilisten (ohne Helden)',
        many: 'Spieler {player} hat im Gebiet {area} mindestens {amount} Zivilisten (ohne Helden)',
      },
      ChestNearPos: 'im Gebiet {area} liegt eine ungeöffnete Kiste',
      NumberOfGoodsInArea:
        'im Gebiet {area} gibt es mindestens {amount} × {good}, am Boden und im Vorrat der Gebäude von Spieler {player}',
      NumberOfHousesInArea:
        'Spieler {player} hat im Gebiet {area} mindestens {amount} × {houseType} (ohne Baustellen)',
      NumberOfGoodsInHousesInArea:
        'die Gebäude von Spieler {player} im Gebiet {area} haben mindestens {amount} × {good} auf Lager',
      NumberOfVehiclesInArea: 'Spieler {player} hat im Gebiet {area} mindestens {amount} × {vehicleType}',
      NumberOfAnimalsInArea: {
        seat: 'Spieler {player} hat im Gebiet {area} mindestens {amount} × {tribe}',
        wild: 'im Gebiet {area} leben mindestens {amount} × {tribe} in freier Wildbahn',
      },
      CheckHumanJob: 'jemand aus Gruppe {people} hat den Beruf: {job}',
      NumberOfGoodsInVehiclesInArea:
        'die Fahrzeuge von Spieler {player} im Gebiet {area} (Art: {vehicleType}) transportieren zusammen mindestens {amount} × {good}',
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
      RemoveHumans: 'Gruppe {people} verschwindet von der Karte (zählt nicht als Tote)',
      RemoveVehicles: 'die Fahrzeuge aus Gruppe {vehicles} verschwinden von der Karte',
      RemoveHouses: 'die Gebäude aus Gruppe {buildings} verschwinden von der Karte',
      RemoveLandscape: 'entferne das Objekt am Punkt {point}',
      PlayCutscene: {
        on: 'zeige die Einleitung {page} und schlage das Missionsbuch künftig dort auf',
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
      DockVehicle: 'lass die Schiffe aus Gruppe {vehicles} am Ufer beim Punkt {point} anlegen',
      PlaySound: 'spiele Geräusch {sound} am Punkt {point} ab',
      CreateTribute:
        'fordere Tribut {tribute} von Spieler {player} für Spieler {otherPlayer}, Beschreibung: {text}',
      AddTributeGoods: 'füge dem Tribut {tribute} hinzu: {amount} × {good}',
      AllowJob: 'hebe für Spieler {player} das Kartenverbot für den Beruf auf: {job}[, Stamm: {tribe}]',
      AllowHouse: 'hebe für Spieler {player} das Kartenverbot auf: {houseType}[, Stamm: {tribe}]',
      AddGoodsToHouses: 'bringe in die Gebäude aus Gruppe {buildings}: {amount} × {good}',
      StartSubMission: {
        subMap: 'wechsle zur Unterkarte {map}',
        separate: 'wechsle zur Karte {map}',
      },
      EndSubMission: 'kehre zur Hauptkarte zurück',
      ChangeVehiclesPlayerId:
        'Spieler {player} übernimmt die Fahrzeuge aus Gruppe {vehicles}, aber die Besatzungen behalten ihren Besitzer',
      ChangeHousesPlayerId: 'Spieler {player} übernimmt die Gebäude aus Gruppe {buildings}',
      SetImportHumanFlag: {
        on: 'zeige die Markierung über Gruppe {people}',
        off: 'blende die Markierung über Gruppe {people} aus',
      },
      EnableJob: 'Spieler {player} erhält die Entdeckung des Berufs: {job}[, Stamm: {tribe}]',
      EnableHouse: 'Spieler {player} erhält die Entdeckung: {houseType}[, Stamm: {tribe}]',
      DisableAll: 'schalte alle Regeln aus',
      AddGoodsToVehicle: 'lade auf die Fahrzeuge aus Gruppe {vehicles}: {amount} × {good}',
      AddGoodsToAnyStock: 'bringe in die Lager von Spieler {player}: {amount} × {good}',
      AllowGood: 'hebe für Spieler {player} das Kartenverbot für das Produkt auf: {good}[, Stamm: {tribe}]',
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
      'Mission quit and play video': 'spiele Film {film} ab',
      SetPlayerBehaviourFlag: {
        on: 'gib den vorhandenen Leuten von Spieler {player} das Verhalten: {behaviour}',
        off: 'nimm den vorhandenen Leuten von Spieler {player} das Verhalten: {behaviour}',
      },
      SetHumanBehaviourFlag: {
        on: 'gib Gruppe {people} das Verhalten: {behaviour}',
        off: 'nimm Gruppe {people} das Verhalten: {behaviour}',
      },
      SetRandomChestOnRandomPos: 'stelle eine Kiste an eine zufällige Stelle der Karte, Inhalt: {chestKinds}',
      RemoveHumansNearPos: 'entferne alle Menschen aus dem Gebiet {area}',
      StopHumanByPlayerId: 'halte alle Menschen von Spieler {player} an, die unterwegs sind',
      SetAnimal:
        'am Punkt {point} erscheint: {tribe}[, Besitzer: Spieler {player}][, Gruppe: {animals}][, Alter: {job}][, Verhalten: {behaviour}]',
      RemoveAnimals: 'die Tiergruppe {animals} verschwindet von der Karte',
      ChangeHumanObjectIdInArea: 'die Leute von Spieler {player} im Gebiet {area} kommen in Gruppe {people}',
      HealHumansInArea: 'heile alle im Gebiet {area}',
      ClearTribute: 'ziehe Tribut {tribute} zurück',
      SetGuiMarker: 'setze Markierung {marker} am Punkt {point}',
      SetHumanName: 'die erste Person aus Gruppe {people} erhält den Namen {text}',
      SetWeather: {
        rain: 'Wetter im Gebiet {square}: Regen, Stärke {density}',
        snow: 'Wetter im Gebiet {square}: Schnee, Stärke {density}',
        clear: 'Wetter im Gebiet {square}: weder Regen noch Schnee',
      },
      StartEarthQuake: 'Erdbeben, {seconds} lang',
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
      SetVertexColor: 'färbe den Boden im Gebiet {area} mit Farbton {tint}',
      RemoveLandscapesInArea: 'entferne alle Objekte aus dem Gebiet {area}',
      MoveUnitsInArea:
        'versetze bis zu {mostPeople} Leute und {mostVehicles} Fahrzeuge von Spieler {player} aus dem Gebiet {area} sofort zum Punkt {destination}, ohne den Weg zurückzulegen',
      SetHouseExtensionLevel:
        'baue die Gebäude aus Gruppe {buildings} auf Stufe {level} um (Arbeiter, Bewohner und Vorrat gehen verloren)',
      InfoClear: {
        seat: 'lösche Infozeile {line} von Spieler {player}',
        every: 'lösche Infozeile {line} bei allen Spielern',
      },
      InfoShowString: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text}',
        every: 'jeder Spieler sieht in Infozeile {line}: {text}',
      },
      InfoCountGoodsInArea: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {good}[, zweite Zahl: {second}]',
        every:
          'jeder Spieler sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {good}[, zweite Zahl: {second}]',
      },
      InfoCountHousesInArea: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {houseType}[, zweite Zahl: {second}]',
        every:
          'jeder Spieler sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {houseType}[, zweite Zahl: {second}]',
      },
      InfoCountHumenInArea: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text} und die aktuelle Personenzahl im Gebiet {area}[, zweite Zahl: {second}]',
        every:
          'jeder Spieler sieht in Infozeile {line}: {text} und die aktuelle Personenzahl im Gebiet {area}[, zweite Zahl: {second}]',
      },
      InfoCountSoldiersInArea: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text} und die aktuelle Soldatenzahl im Gebiet {area}[, zweite Zahl: {second}]',
        every:
          'jeder Spieler sieht in Infozeile {line}: {text} und die aktuelle Soldatenzahl im Gebiet {area}[, zweite Zahl: {second}]',
      },
      InfoCountAnimalsInArea: {
        seat: 'Spieler {player} sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {tribe}[, zweite Zahl: {second}]',
        every:
          'jeder Spieler sieht in Infozeile {line}: {text} und die aktuelle Anzahl im Gebiet {area}: {tribe}[, zweite Zahl: {second}]',
      },
      RemoveFXSmokeLandscapeInArea: 'entferne den Rauch aus dem Gebiet {area}',
      ChangeAnimalPlayerIdInArea: {
        seats:
          'Spieler {otherPlayer} übernimmt bis zu {amount} × {tribe} von Spieler {player} im Gebiet {area}',
        fromWild:
          'Spieler {otherPlayer} zähmt im Gebiet {area} bis zu {amount} × {tribe} aus freier Wildbahn',
        toWild: 'bis zu {amount} × {tribe} von Spieler {player} im Gebiet {area} verwildern',
      },
      RemoveHPsOfHousesInArea: {
        one: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkt ab',
        few: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab',
        many: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab',
      },
      RemoveBlockerLandscapeInArea: 'entferne die unsichtbaren Sperren aus dem Gebiet {area}',
      RemoveFX1LandscapeInArea: 'entferne Nebel und Wasserfälle aus dem Gebiet {area}',
      RemoveFX2LandscapeInArea: 'entferne Feuer und Rauch aus dem Gebiet {area}',
      SetCameraPosition: 'bewege die Kamera zum Punkt {point}',
      SetHumanX:
        'Spieler {player} erhält: {amount} × {job} am Punkt {point}[, Stamm: {tribe}][, Gruppe: {people}][, Verhalten: {behaviour}]',
      RemoveHPsOfHousesInAreaX: {
        one: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkt ab, außer Gruppe {buildings}',
        few: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab, außer Gruppe {buildings}',
        many: 'ziehe den Gebäuden von Spieler {player} im Gebiet {area} {amount} Lebenspunkte ab, außer Gruppe {buildings}',
      },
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
      MoveHuman:
        'versetze bis zu {most} Leute aus Gruppe {people} sofort zum Punkt {point}, ohne den Weg zurückzulegen',
      SetHouseBehaviourFlag: {
        shielded: 'die Gebäude aus Gruppe {buildings} werden unzerstörbar',
        exposed: 'die Gebäude aus Gruppe {buildings} werden zerstörbar',
        otherOn: 'die Gebäude aus Gruppe {buildings} erhalten die unbekannte Eigenschaft {bit}',
        otherOff: 'die Gebäude aus Gruppe {buildings} verlieren die unbekannte Eigenschaft {bit}',
      },
      ChangeMissionIdOfVehiclesInRange:
        'die Fahrzeuge von Spieler {player} im Gebiet {area} kommen in Gruppe {vehicles}',
      RemoveVehiclesWithMissionId: {
        on: 'entferne bis zu {most} Fahrzeuge aus Gruppe {vehicles} samt Besatzung',
        off: 'entferne bis zu {most} Fahrzeuge aus Gruppe {vehicles}',
      },
      SetImportLandscapeMarker: {
        on: 'setze ein Story-Zeichen am Punkt {point}',
        off: 'entferne die Story-Zeichen vom Punkt {point}',
      },
      SetVertexColorOnLand: 'färbe das Land im Gebiet {area} mit Farbton {tint}, ohne Wasser',
      ChangeMissionIdOfPlayersVehiclesOnContinent:
        'die Fahrzeuge von Spieler {player} auf der Landmasse von Punkt {point} kommen in Gruppe {vehicles}',
      ChangeMissionIdOfVehicles: {
        group: 'die Fahrzeuge aus Gruppe {vehicles} wechseln in Gruppe {toVehicles}',
        leave: 'die Fahrzeuge aus Gruppe {vehicles} verlassen ihre Gruppe',
      },
      SetRandomChestOnPosition: 'stelle eine Kiste in die Nähe von Punkt {point}, Inhalt: {chestKinds}',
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
      unlockHouse: 'schalte für Spieler {player} frei: {houseType}[, Stamm: {tribe}]',
      unlockJob: 'schalte für Spieler {player} den Beruf frei: {job}[, Stamm: {tribe}]',
      unlockGood: 'schalte für Spieler {player} das Produkt frei: {good}[, Stamm: {tribe}]',
    },
    time: {
      afterStart: 'seit Spielbeginn sind {seconds} vergangen',
      every: 'alle {seconds}',
      pause: 'höchstens alle {seconds}',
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
      pause: '{conditions}, höchstens alle {time}',
      empty: 'Diese Regel bewirkt noch nichts.',
    },
    joiners: { and: ' und ', or: ' oder ', list: '; ', next: '; ' },
    endings: {
      once: 'Einmal.',
      repeat: 'Wiederholen.',
      repeatUnpaced: 'Wiederholen (alle {seconds} s geprüft, solange die Bedingungen erfüllt sind).',
    },
    values: {
      seat: '{number} ({name})',
      wild: 'wild',
      every: 'alle Spieler',
      quoted: '„{text}“',
      untagged: 'alle ohne Gruppe (alle Spieler)',
      point: '{x}, {y}',
      area: '{x}, {y} (Reichweite {range})',
      square: '{x}, {y} (halbe Seitenlänge {half})',
      hexes: { one: '{count} Hexfeld', few: '{count} Hexfelder', many: '{count} Hexfelder' },
      rule: '#{number}',
      campaignMap: '{mission} aus Kampagne {campaign}',
      noText: '(kein Text)',
      list: ', ',
      otherTraits: 'unbekannte Eigenschaften ({mask})',
      none: 'keine',
    },
    traits: {
      noNeeds: 'keine Bedürfnisse',
      idle: 'arbeitet nicht',
      passive: 'passiv',
      invulnerable: 'unsterblich',
      quiet: 'keine Meldungen',
      noOrders: 'nimmt keine Befehle an',
      fixedJob: 'behält den Beruf',
      marked: 'markiert',
      roams: 'geht überallhin',
      slow: 'langsam',
      noExperience: 'sammelt keine Erfahrung',
      lastingShoes: 'Schuhe nutzen sich nicht ab',
      aggressive: 'aggressiv',
      ghost: 'Geist',
      contained: 'Schläge breiten sich nicht aus',
      defensiveMonster: 'Monster beginnt in Verteidigung',
      fast: 'schnell',
      ageless: 'altert nicht',
      heroGlow: 'Heldenschein',
      guard: 'Wachposten',
      storyCharacter: 'Story-Figur',
    },
    chests: {
      soldiers: 'Soldaten',
      tower: 'Turm',
      catapult: 'Katapult',
      goods: 'Waren',
      buildings: 'Gebäude und Briefe',
      empty: 'leer',
      potions: 'Tränke',
      amulets: 'Amulette',
      wolves: 'Wölfe',
      armour: 'Rüstungen',
      lions: 'Löwen',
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
