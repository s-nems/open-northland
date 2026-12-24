import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** Le condizioni che una regola in cui nessuna deve essere soddisfatta legge con parole proprie, come non soddisfatte. */
export const negated = {
  timePassed: 'sono trascorsi meno di {seconds} da quando questa regola è stata attivata',
  ruleActive: 'la regola {rule} è disattivata',
  ruleLastHeld: 'la regola {rule} non è ancora scattata',
  ruleHolds: 'le condizioni della regola {rule} non sono soddisfatte in questo momento',
  seatDefenceless:
    'il giocatore {seat} ha ancora un edificio di difesa (uno che può attivare la modalità difensiva: quartier generale, caserma, torri)',
  seatDefeated: 'il giocatore {seat} è ancora in gioco',
  peaceHolds: 'non dura la tregua iniziale impostata nella lobby (è finita oppure la partita non la prevede)',
  inhabitantCount: plural(
    'il giocatore {seat} ha meno di {count} abitante',
    'il giocatore {seat} ha meno di {count} abitanti',
  ),
  soldierCount: plural(
    'il giocatore {seat} ha meno di {count} soldato',
    'il giocatore {seat} ha meno di {count} soldati',
  ),
  personCount: {
    join: plural(
      'il giocatore {seat} ha meno di {count} persona con la professione {identity}[ (le persone contate entrano nel gruppo {into})]',
      'il giocatore {seat} ha meno di {count} persone con la professione {identity}[ (le persone contate entrano nel gruppo {into})]',
    ),
    leave: plural(
      'il giocatore {seat} ha meno di {count} persona con la professione {identity}[ (le persone contate lasciano {into})]',
      'il giocatore {seat} ha meno di {count} persone con la professione {identity}[ (le persone contate lasciano {into})]',
    ),
  },
  housedCount: plural(
    "il giocatore {seat} ha meno di {count} adulto che vive in un'abitazione",
    "il giocatore {seat} ha meno di {count} adulti che vivono in un'abitazione",
  ),
  workerCount: plural(
    'il giocatore {seat} ha meno di {count} persona con la professione {identity} che ha un luogo di lavoro',
    'il giocatore {seat} ha meno di {count} persone con la professione {identity} che hanno un luogo di lavoro',
  ),
  groupGone: {
    people: 'qualcuno del gruppo {group} è ancora vivo',
    vehicles: 'resta ancora un veicolo del gruppo {group}',
    buildings: 'è ancora in piedi un edificio del gruppo {group}',
    animals: 'un animale del gruppo {group} è ancora vivo',
  },
  casualtyCount: {
    peopleLost: plural(
      'il giocatore {seat} ha perso finora meno di {count} persona',
      'il giocatore {seat} ha perso finora meno di {count} persone',
    ),
    soldiersLost: plural(
      'il giocatore {seat} ha perso finora meno di {count} soldato',
      'il giocatore {seat} ha perso finora meno di {count} soldati',
    ),
    peopleKilled: plural(
      'il giocatore {seat} ha ucciso finora meno di {count} persona',
      'il giocatore {seat} ha ucciso finora meno di {count} persone',
    ),
    peopleLostSinceOn: plural(
      'il giocatore {seat} ha perso meno di {count} persona da quando questa regola è stata attivata',
      'il giocatore {seat} ha perso meno di {count} persone da quando questa regola è stata attivata',
    ),
    soldiersLostSinceOn: plural(
      'il giocatore {seat} ha perso meno di {count} soldato da quando questa regola è stata attivata',
      'il giocatore {seat} ha perso meno di {count} soldati da quando questa regola è stata attivata',
    ),
    peopleKilledSinceOn: plural(
      'il giocatore {seat} ha ucciso meno di {count} persona da quando questa regola è stata attivata',
      'il giocatore {seat} ha ucciso meno di {count} persone da quando questa regola è stata attivata',
    ),
  },
  animalCount: {
    seat: plural(
      'il giocatore {seat} possiede meno di {count} animale della specie {species}',
      'il giocatore {seat} possiede meno di {count} animali della specie {species}',
    ),
    wild: plural(
      'sulla mappa vive allo stato selvatico meno di {count} animale della specie {species}',
      'sulla mappa vivono allo stato selvatico meno di {count} animali della specie {species}',
    ),
  },
  seatInArea: "il giocatore {seat} non ha nessuno nell'area {area} (né persone né veicoli)",
  groupInArea: {
    people: "nessuno del gruppo {group} è nell'area {area}",
    vehicles: "nessun veicolo del gruppo {group} è nell'area {area}",
  },
  soldierCountInArea: plural(
    "il giocatore {seat} ha meno di {count} soldato nell'area {area} (eroi esclusi)",
    "il giocatore {seat} ha meno di {count} soldati nell'area {area} (eroi esclusi)",
  ),
  civilianCountInArea: plural(
    "il giocatore {seat} ha meno di {count} civile nell'area {area} (eroi esclusi)",
    "il giocatore {seat} ha meno di {count} civili nell'area {area} (eroi esclusi)",
  ),
  animalCountInArea: {
    seat: plural(
      "il giocatore {seat} ha meno di {count} animale della specie {species} nell'area {area}",
      "il giocatore {seat} ha meno di {count} animali della specie {species} nell'area {area}",
    ),
    wild: plural(
      "nell'area {area} vive allo stato selvatico meno di {count} animale della specie {species}",
      "nell'area {area} vivono allo stato selvatico meno di {count} animali della specie {species}",
    ),
  },
  seatBuildingRevealed: 'il giocatore {seat} non ha ancora scoperto nessun edificio del giocatore {owner}',
  groupRevealed: {
    people: 'nessuno del gruppo {group} si trova su terreno esplorato dal giocatore {seat}',
    vehicles: 'nessun veicolo del gruppo {group} si trova su terreno esplorato dal giocatore {seat}',
    buildings: 'nessun edificio del gruppo {group} si trova su terreno esplorato dal giocatore {seat}',
    animals: 'nessun animale del gruppo {group} si trova su terreno esplorato dal giocatore {seat}',
  },
  peopleOnLand: 'nessuno del gruppo {people} è sulla stessa terraferma del punto {point}',
  vehicleCount: {
    join: plural(
      'il giocatore {seat} possiede meno di {count} veicolo del tipo {vehicleType}[ (i veicoli contati entrano nel gruppo {into})]',
      'il giocatore {seat} possiede meno di {count} veicoli del tipo {vehicleType}[ (i veicoli contati entrano nel gruppo {into})]',
    ),
    leave: plural(
      'il giocatore {seat} possiede meno di {count} veicolo del tipo {vehicleType}[ (i veicoli contati lasciano {into})]',
      'il giocatore {seat} possiede meno di {count} veicoli del tipo {vehicleType}[ (i veicoli contati lasciano {into})]',
    ),
  },
  vehicleCountInArea: plural(
    "il giocatore {seat} ha meno di {count} veicolo del tipo {vehicleType} nell'area {area}",
    "il giocatore {seat} ha meno di {count} veicoli del tipo {vehicleType} nell'area {area}",
  ),
  goodsAmountInVehiclesInArea:
    "i veicoli del tipo {vehicleType} del giocatore {seat} nell'area {area} trasportano in tutto meno di {amount} × {good}",
  peopleAboard: 'non tutto il gruppo {people} è a bordo di un veicolo del gruppo {vehicles}',
  buildingCount: {
    join: 'il giocatore {seat} ha meno di {count} × {houseType} (cantieri esclusi[, gli edifici contati entrano nel gruppo {into}])',
    leave:
      'il giocatore {seat} ha meno di {count} × {houseType} (cantieri esclusi[, gli edifici contati lasciano {into}])',
  },
  buildingCountInArea:
    "il giocatore {seat} ha meno di {count} × {houseType} nell'area {area} (cantieri esclusi)",
  tributePaid: 'il tributo {tribute} non è stato pagato',
  buttonPressed: 'il giocatore {seat} non clicca il pulsante {button}',
  questionAnswered: "il giocatore {seat} non sceglie l'opzione {answer} della scelta {question}",
  goodsAmountInArea:
    "l'area {area} contiene meno di {amount} × {good} (contano sia la merce a terra sia le scorte degli edifici del giocatore {seat})",
  goodsAmountInBuildingsInArea:
    "gli edifici del giocatore {seat} nell'area {area} hanno nelle scorte in tutto meno di {amount} × {good}",
  goodsAmount: 'il giocatore {seat} ha nelle scorte meno di {amount} × {good}',
  goodsAmountInGroup: {
    vehicles: 'i veicoli del gruppo {group} trasportano in tutto meno di {amount} × {good}',
    buildings: 'gli edifici del gruppo {group} hanno nelle scorte in tutto meno di {amount} × {good}',
  },
  tradedGoodsAmount: plural(
    'i mercanti del giocatore {seat} hanno preso finora dal giocatore {from} meno di {amount} pezzo di merce',
    'i mercanti del giocatore {seat} hanno preso finora dal giocatore {from} meno di {amount} pezzi di merce',
  ),
  chestInArea: "nell'area {area} non c'è nessuna cassa ancora chiusa",
  counterIs: {
    atLeast: 'il contatore {counter} vale meno di {value}',
    atMost: 'il contatore {counter} vale più di {value}',
    equal: 'il contatore {counter} non vale {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
