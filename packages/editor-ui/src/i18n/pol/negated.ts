import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** Warunki, które reguła wymagająca, by żaden nie był spełniony, czyta własnymi słowami jako niespełnione. */
export const negated = {
  timePassed: 'od włączenia tej reguły minęło mniej niż {seconds}',
  ruleActive: 'reguła {rule} jest wyłączona',
  ruleLastHeld: 'reguła {rule} jeszcze nie zadziałała',
  ruleHolds: 'warunki reguły {rule} nie są w tej chwili spełnione',
  seatDefenceless:
    'gracz {seat} ma jeszcze budynek obronny (taki, w którym można bić na alarm: kwatera główna, koszary, wieże)',
  seatDefeated: 'gracz {seat} jest wciąż w grze',
  peaceHolds: 'nie trwa czas pokoju ustawiony w lobby (minął albo w tym meczu go nie ma)',
  inhabitantCount: plural(
    'gracz {seat} ma mniej niż {count} mieszkańca',
    'gracz {seat} ma mniej niż {count} mieszkańców',
    'gracz {seat} ma mniej niż {count} mieszkańców',
  ),
  soldierCount: plural(
    'gracz {seat} ma mniej niż {count} żołnierza',
    'gracz {seat} ma mniej niż {count} żołnierzy',
    'gracz {seat} ma mniej niż {count} żołnierzy',
  ),
  personCount: {
    join: plural(
      'gracz {seat} ma mniej niż {count} człowieka w zawodzie {identity}[, a policzeni ludzie trafiają do grupy {into}]',
      'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}[, a policzeni ludzie trafiają do grupy {into}]',
      'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}[, a policzeni ludzie trafiają do grupy {into}]',
    ),
    leave: plural(
      'gracz {seat} ma mniej niż {count} człowieka w zawodzie {identity}[, a policzeni ludzie opuszczają {into}]',
      'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}[, a policzeni ludzie opuszczają {into}]',
      'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}[, a policzeni ludzie opuszczają {into}]',
    ),
  },
  housedCount: plural(
    'gracz {seat} ma mniej niż {count} dorosłego, który mieszka w domu',
    'gracz {seat} ma mniej niż {count} dorosłych, którzy mieszkają w domu',
    'gracz {seat} ma mniej niż {count} dorosłych, którzy mieszkają w domu',
  ),
  workerCount: plural(
    'gracz {seat} ma mniej niż {count} człowieka w zawodzie {identity}, który ma miejsce pracy',
    'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}, którzy mają miejsce pracy',
    'gracz {seat} ma mniej niż {count} ludzi w zawodzie {identity}, którzy mają miejsce pracy',
  ),
  groupGone: {
    people: 'ktoś z grupy {group} jeszcze żyje',
    vehicles: 'z grupy {group} został jeszcze jakiś wehikuł',
    buildings: 'jakiś budynek z grupy {group} jeszcze stoi',
    animals: 'jakieś zwierzę z grupy {group} jeszcze żyje',
  },
  casualtyCount: {
    peopleLost: plural(
      'gracz {seat} stracił dotąd mniej niż {count} człowieka',
      'gracz {seat} stracił dotąd mniej niż {count} ludzi',
      'gracz {seat} stracił dotąd mniej niż {count} ludzi',
    ),
    soldiersLost: plural(
      'gracz {seat} stracił dotąd mniej niż {count} żołnierza',
      'gracz {seat} stracił dotąd mniej niż {count} żołnierzy',
      'gracz {seat} stracił dotąd mniej niż {count} żołnierzy',
    ),
    peopleKilled: plural(
      'gracz {seat} zabił dotąd mniej niż {count} człowieka',
      'gracz {seat} zabił dotąd mniej niż {count} ludzi',
      'gracz {seat} zabił dotąd mniej niż {count} ludzi',
    ),
    peopleLostSinceOn: plural(
      'gracz {seat} stracił mniej niż {count} człowieka, odkąd tę regułę włączono',
      'gracz {seat} stracił mniej niż {count} ludzi, odkąd tę regułę włączono',
      'gracz {seat} stracił mniej niż {count} ludzi, odkąd tę regułę włączono',
    ),
    soldiersLostSinceOn: plural(
      'gracz {seat} stracił mniej niż {count} żołnierza, odkąd tę regułę włączono',
      'gracz {seat} stracił mniej niż {count} żołnierzy, odkąd tę regułę włączono',
      'gracz {seat} stracił mniej niż {count} żołnierzy, odkąd tę regułę włączono',
    ),
    peopleKilledSinceOn: plural(
      'gracz {seat} zabił mniej niż {count} człowieka, odkąd tę regułę włączono',
      'gracz {seat} zabił mniej niż {count} ludzi, odkąd tę regułę włączono',
      'gracz {seat} zabił mniej niż {count} ludzi, odkąd tę regułę włączono',
    ),
  },
  animalCount: {
    seat: plural(
      'gracz {seat} ma mniej niż {count} zwierzę gatunku {species}',
      'gracz {seat} ma mniej niż {count} zwierzęta gatunku {species}',
      'gracz {seat} ma mniej niż {count} zwierząt gatunku {species}',
    ),
    wild: plural('dziko żyjących zwierząt gatunku {species} jest na mapie mniej niż {count}'),
  },
  seatInArea: 'gracz {seat} nie ma nikogo w obszarze {area} (ani człowieka, ani wehikułu)',
  groupInArea: {
    people: 'nikogo z grupy {group} nie ma w obszarze {area}',
    vehicles: 'żadnego wehikułu z grupy {group} nie ma w obszarze {area}',
  },
  soldierCountInArea: plural(
    'gracz {seat} ma w obszarze {area} mniej niż {count} żołnierza (bez bohaterów)',
    'gracz {seat} ma w obszarze {area} mniej niż {count} żołnierzy (bez bohaterów)',
    'gracz {seat} ma w obszarze {area} mniej niż {count} żołnierzy (bez bohaterów)',
  ),
  civilianCountInArea: plural(
    'gracz {seat} ma w obszarze {area} mniej niż {count} cywila (bez bohaterów)',
    'gracz {seat} ma w obszarze {area} mniej niż {count} cywilów (bez bohaterów)',
    'gracz {seat} ma w obszarze {area} mniej niż {count} cywilów (bez bohaterów)',
  ),
  animalCountInArea: {
    seat: plural(
      'gracz {seat} ma w obszarze {area} mniej niż {count} zwierzę gatunku {species}',
      'gracz {seat} ma w obszarze {area} mniej niż {count} zwierzęta gatunku {species}',
      'gracz {seat} ma w obszarze {area} mniej niż {count} zwierząt gatunku {species}',
    ),
    wild: plural('dziko żyjących zwierząt gatunku {species} jest w obszarze {area} mniej niż {count}'),
  },
  seatBuildingRevealed: 'gracz {seat} nie odkrył jeszcze żadnego budynku gracza {owner}',
  groupRevealed: {
    people: 'nikt z grupy {group} nie stoi na terenie odkrytym przez gracza {seat}',
    vehicles: 'żaden wehikuł z grupy {group} nie stoi na terenie odkrytym przez gracza {seat}',
    buildings: 'żaden budynek z grupy {group} nie stoi na terenie odkrytym przez gracza {seat}',
    animals: 'żadne zwierzę z grupy {group} nie stoi na terenie odkrytym przez gracza {seat}',
  },
  peopleOnLand: 'nikt z grupy {people} nie jest na tym samym lądzie co punkt {point}',
  vehicleCount: {
    join: plural(
      'gracz {seat} ma mniej niż {count} wehikuł typu {vehicleType}[, a policzone wehikuły trafiają do grupy {into}]',
      'gracz {seat} ma mniej niż {count} wehikuły typu {vehicleType}[, a policzone wehikuły trafiają do grupy {into}]',
      'gracz {seat} ma mniej niż {count} wehikułów typu {vehicleType}[, a policzone wehikuły trafiają do grupy {into}]',
    ),
    leave: plural(
      'gracz {seat} ma mniej niż {count} wehikuł typu {vehicleType}[, a policzone wehikuły opuszczają {into}]',
      'gracz {seat} ma mniej niż {count} wehikuły typu {vehicleType}[, a policzone wehikuły opuszczają {into}]',
      'gracz {seat} ma mniej niż {count} wehikułów typu {vehicleType}[, a policzone wehikuły opuszczają {into}]',
    ),
  },
  vehicleCountInArea: plural(
    'gracz {seat} ma w obszarze {area} mniej niż {count} wehikuł typu {vehicleType}',
    'gracz {seat} ma w obszarze {area} mniej niż {count} wehikuły typu {vehicleType}',
    'gracz {seat} ma w obszarze {area} mniej niż {count} wehikułów typu {vehicleType}',
  ),
  goodsAmountInVehiclesInArea:
    'wehikuły typu {vehicleType} gracza {seat} w obszarze {area} wiozą razem mniej niż {amount} × {good}',
  peopleAboard: 'nie wszyscy z grupy {people} są na pokładzie wehikułu z grupy {vehicles}',
  buildingCount: {
    join: 'gracz {seat} ma mniej niż {count} × {houseType} (place budowy się nie liczą)[, a policzone budynki trafiają do grupy {into}]',
    leave:
      'gracz {seat} ma mniej niż {count} × {houseType} (place budowy się nie liczą)[, a policzone budynki opuszczają {into}]',
  },
  buildingCountInArea:
    'gracz {seat} ma w obszarze {area} mniej niż {count} × {houseType} (place budowy się nie liczą)',
  tributePaid: 'trybut {tribute} nie jest zapłacony',
  buttonPressed: 'gracz {seat} nie klika przycisku {button}',
  questionAnswered: 'gracz {seat} nie wybiera opcji {answer} wyboru {question}',
  goodsAmountInArea:
    'towaru {good} jest w obszarze {area} mniej niż {amount} (liczy się ziemia oraz zapasy budynków gracza {seat})',
  goodsAmountInBuildingsInArea:
    'budynki gracza {seat} w obszarze {area} mają razem w zapasach mniej niż {amount} × {good}',
  goodsAmount: 'gracz {seat} ma w zapasach mniej niż {amount} × {good}',
  goodsAmountInGroup: {
    vehicles: 'wehikuły z grupy {group} wiozą razem mniej niż {amount} × {good}',
    buildings: 'budynki z grupy {group} mają razem w zapasach mniej niż {amount} × {good}',
  },
  tradedGoodsAmount: plural(
    'kupcy gracza {seat} odebrali dotąd od gracza {from} mniej niż {amount} sztukę towaru',
    'kupcy gracza {seat} odebrali dotąd od gracza {from} mniej niż {amount} sztuki towaru',
    'kupcy gracza {seat} odebrali dotąd od gracza {from} mniej niż {amount} sztuk towaru',
  ),
  chestInArea: 'w obszarze {area} nie leży żadna nieotwarta skrzynia',
  counterIs: {
    atLeast: 'licznik {counter} ma wartość mniejszą niż {value}',
    atMost: 'licznik {counter} ma wartość większą niż {value}',
    equal: 'licznik {counter} ma wartość inną niż {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
