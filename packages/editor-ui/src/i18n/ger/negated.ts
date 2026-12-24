import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** Bedingungen, die eine Regel, bei der keine erfüllt sein darf, in eigenen Worten als nicht erfüllt liest. */
export const negated = {
  timePassed: 'diese Regel ist seit weniger als {seconds} eingeschaltet',
  ruleActive: 'Regel {rule} ist ausgeschaltet',
  ruleLastHeld: 'Regel {rule} hat noch nicht ausgelöst',
  ruleHolds: 'die Bedingungen von Regel {rule} sind gerade nicht erfüllt',
  seatDefenceless:
    'Spieler {seat} hat noch ein Verteidigungsgebäude (eines mit Verteidigungsmodus: Hauptquartier, Kaserne, Türme)',
  seatDefeated: 'Spieler {seat} ist noch im Spiel',
  peaceHolds: 'die in der Lobby eingestellte Friedenszeit läuft nicht (abgelaufen bzw. nie eingestellt)',
  inhabitantCount: plural('Spieler {seat} hat weniger als {count} Einwohner'),
  soldierCount: plural('Spieler {seat} hat weniger als {count} Soldaten'),
  personCount: {
    join: plural(
      'Spieler {seat} hat weniger als {count} Menschen mit dem Beruf {identity}[, wobei die gezählten Menschen in Gruppe {into} kommen]',
    ),
    leave: plural(
      'Spieler {seat} hat weniger als {count} Menschen mit dem Beruf {identity}[, wobei die gezählten Menschen {into} verlassen]',
    ),
  },
  housedCount: plural(
    'Spieler {seat} hat weniger als {count} Erwachsenen, der ein Zuhause hat',
    'Spieler {seat} hat weniger als {count} Erwachsene, die ein Zuhause haben',
  ),
  workerCount: plural(
    'Spieler {seat} hat weniger als {count} Menschen mit dem Beruf {identity}, der einen Arbeitsplatz hat',
    'Spieler {seat} hat weniger als {count} Menschen mit dem Beruf {identity}, die einen Arbeitsplatz haben',
  ),
  groupGone: {
    people: 'in Gruppe {group} lebt noch jemand',
    vehicles: 'aus Gruppe {group} ist noch ein Fahrzeug übrig',
    buildings: 'aus Gruppe {group} steht noch ein Gebäude',
    animals: 'in Gruppe {group} lebt noch ein Tier',
  },
  casualtyCount: {
    peopleLost: plural('Spieler {seat} hat bisher weniger als {count} Menschen verloren'),
    soldiersLost: plural('Spieler {seat} hat bisher weniger als {count} Soldaten verloren'),
    peopleKilled: plural('Spieler {seat} hat bisher weniger als {count} Menschen getötet'),
    peopleLostSinceOn: plural(
      'Spieler {seat} hat weniger als {count} Menschen verloren, seit diese Regel eingeschaltet wurde',
    ),
    soldiersLostSinceOn: plural(
      'Spieler {seat} hat weniger als {count} Soldaten verloren, seit diese Regel eingeschaltet wurde',
    ),
    peopleKilledSinceOn: plural(
      'Spieler {seat} hat weniger als {count} Menschen getötet, seit diese Regel eingeschaltet wurde',
    ),
  },
  animalCount: {
    seat: plural(
      'Spieler {seat} besitzt weniger als {count} Tier der Art {species}',
      'Spieler {seat} besitzt weniger als {count} Tiere der Art {species}',
    ),
    wild: plural(
      'auf der Karte lebt weniger als {count} Tier der Art {species} in freier Wildbahn',
      'auf der Karte leben weniger als {count} Tiere der Art {species} in freier Wildbahn',
    ),
  },
  seatInArea: 'Spieler {seat} hat niemanden im Gebiet {area} (weder Mensch noch Fahrzeug)',
  groupInArea: {
    people: 'niemand aus Gruppe {group} ist im Gebiet {area}',
    vehicles: 'kein Fahrzeug aus Gruppe {group} ist im Gebiet {area}',
  },
  soldierCountInArea: plural(
    'Spieler {seat} hat im Gebiet {area} weniger als {count} Soldaten (ohne Helden)',
  ),
  civilianCountInArea: plural(
    'Spieler {seat} hat im Gebiet {area} weniger als {count} Zivilisten (ohne Helden)',
  ),
  animalCountInArea: {
    seat: plural(
      'Spieler {seat} hat im Gebiet {area} weniger als {count} Tier der Art {species}',
      'Spieler {seat} hat im Gebiet {area} weniger als {count} Tiere der Art {species}',
    ),
    wild: plural(
      'im Gebiet {area} lebt weniger als {count} Tier der Art {species} in freier Wildbahn',
      'im Gebiet {area} leben weniger als {count} Tiere der Art {species} in freier Wildbahn',
    ),
  },
  seatBuildingRevealed: 'Spieler {seat} hat noch kein Gebäude von Spieler {owner} entdeckt',
  groupRevealed: {
    people: 'niemand aus Gruppe {group} steht auf Gelände, das Spieler {seat} erkundet hat',
    vehicles: 'kein Fahrzeug aus Gruppe {group} steht auf Gelände, das Spieler {seat} erkundet hat',
    buildings: 'kein Gebäude aus Gruppe {group} steht auf Gelände, das Spieler {seat} erkundet hat',
    animals: 'kein Tier aus Gruppe {group} steht auf Gelände, das Spieler {seat} erkundet hat',
  },
  peopleOnLand: 'niemand aus Gruppe {people} ist auf derselben Landmasse wie Punkt {point}',
  vehicleCount: {
    join: plural(
      'Spieler {seat} besitzt weniger als {count} Fahrzeug vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge in Gruppe {into} kommen]',
      'Spieler {seat} besitzt weniger als {count} Fahrzeuge vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge in Gruppe {into} kommen]',
    ),
    leave: plural(
      'Spieler {seat} besitzt weniger als {count} Fahrzeug vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge {into} verlassen]',
      'Spieler {seat} besitzt weniger als {count} Fahrzeuge vom Typ {vehicleType}[, wobei die gezählten Fahrzeuge {into} verlassen]',
    ),
  },
  vehicleCountInArea: plural(
    'Spieler {seat} hat im Gebiet {area} weniger als {count} Fahrzeug vom Typ {vehicleType}',
    'Spieler {seat} hat im Gebiet {area} weniger als {count} Fahrzeuge vom Typ {vehicleType}',
  ),
  goodsAmountInVehiclesInArea:
    'die Fahrzeuge vom Typ {vehicleType} von Spieler {seat} im Gebiet {area} transportieren zusammen weniger als {amount} × {good}',
  peopleAboard: 'nicht alle aus Gruppe {people} sind an Bord eines Fahrzeugs aus Gruppe {vehicles}',
  buildingCount: {
    join: 'Spieler {seat} hat weniger als {count} × {houseType} (Baustellen zählen nicht)[, wobei die gezählten Gebäude in Gruppe {into} kommen]',
    leave:
      'Spieler {seat} hat weniger als {count} × {houseType} (Baustellen zählen nicht)[, wobei die gezählten Gebäude {into} verlassen]',
  },
  buildingCountInArea:
    'Spieler {seat} hat im Gebiet {area} weniger als {count} × {houseType} (Baustellen zählen nicht)',
  tributePaid: 'Tribut {tribute} ist nicht bezahlt',
  buttonPressed: 'Spieler {seat} klickt nicht auf Schaltfläche {button}',
  questionAnswered: 'Spieler {seat} wählt nicht Option {answer} der Entscheidung {question}',
  goodsAmountInArea:
    'im Gebiet {area} gibt es weniger als {amount} × {good} (es zählen der Boden sowie der Vorrat der Gebäude von Spieler {seat})',
  goodsAmountInBuildingsInArea:
    'die Gebäude von Spieler {seat} im Gebiet {area} haben zusammen weniger als {amount} × {good} auf Lager',
  goodsAmount: 'Spieler {seat} hat weniger als {amount} × {good} auf Lager',
  goodsAmountInGroup: {
    vehicles: 'die Fahrzeuge aus Gruppe {group} transportieren zusammen weniger als {amount} × {good}',
    buildings: 'die Gebäude aus Gruppe {group} haben zusammen weniger als {amount} × {good} auf Lager',
  },
  tradedGoodsAmount: plural(
    'die Händler von Spieler {seat} haben von Spieler {from} bisher weniger als {amount} Stück Ware erhandelt',
  ),
  chestInArea: 'im Gebiet {area} liegt keine ungeöffnete Kiste',
  counterIs: {
    atLeast: 'Zähler {counter} steht unter {value}',
    atMost: 'Zähler {counter} steht über {value}',
    equal: 'Zähler {counter} steht nicht auf {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
