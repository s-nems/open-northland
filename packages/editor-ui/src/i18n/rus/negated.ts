import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

/** Условия, которые правило, где ни одно не должно выполняться, читает своими словами как невыполненные. */
export const negated = {
  timePassed: 'с включения этого правила прошло меньше {seconds}',
  ruleActive: 'правило {rule} выключено',
  ruleLastHeld: 'правило {rule} ещё не сработало',
  ruleHolds: 'условия правила {rule} сейчас не выполняются',
  seatDefenceless:
    'у игрока {seat} ещё есть оборонительное здание (такое, где можно включить режим обороны: центр, казармы, башни)',
  seatDefeated: 'игрок {seat} ещё в игре',
  peaceHolds: 'мирное время, заданное в лобби, не действует (закончилось либо его нет в матче)',
  inhabitantCount: plural('у игрока {seat} меньше {count} жителя', 'у игрока {seat} меньше {count} жителей'),
  soldierCount: plural('у игрока {seat} меньше {count} солдата', 'у игрока {seat} меньше {count} солдат'),
  personCount: {
    join: plural(
      'у игрока {seat} меньше {count} человека с профессией {identity}[, а учтённые люди попадают в группу {into}]',
      'у игрока {seat} меньше {count} человек с профессией {identity}[, а учтённые люди попадают в группу {into}]',
    ),
    leave: plural(
      'у игрока {seat} меньше {count} человека с профессией {identity}[, а учтённые люди покидают {into}]',
      'у игрока {seat} меньше {count} человек с профессией {identity}[, а учтённые люди покидают {into}]',
    ),
  },
  housedCount: plural(
    'у игрока {seat} меньше {count} взрослого, живущего в доме',
    'у игрока {seat} меньше {count} взрослых, живущих в доме',
  ),
  workerCount: plural(
    'у игрока {seat} меньше {count} человека с профессией {identity}, у которого есть рабочее место',
    'у игрока {seat} меньше {count} человек с профессией {identity}, у которых есть рабочее место',
  ),
  groupGone: {
    people: 'в группе {group} ещё есть кто-то живой',
    vehicles: 'из группы {group} ещё осталась машина',
    buildings: 'из группы {group} ещё стоит здание',
    animals: 'в группе животных {group} ещё есть кто-то живой',
  },
  casualtyCount: {
    peopleLost: plural(
      'игрок {seat} потерял пока меньше {count} человека',
      'игрок {seat} потерял пока меньше {count} человек',
    ),
    soldiersLost: plural(
      'игрок {seat} потерял пока меньше {count} солдата',
      'игрок {seat} потерял пока меньше {count} солдат',
    ),
    peopleKilled: plural(
      'игрок {seat} убил пока меньше {count} человека',
      'игрок {seat} убил пока меньше {count} человек',
    ),
    peopleLostSinceOn: plural(
      'игрок {seat} потерял меньше {count} человека с тех пор, как это правило включили',
      'игрок {seat} потерял меньше {count} человек с тех пор, как это правило включили',
    ),
    soldiersLostSinceOn: plural(
      'игрок {seat} потерял меньше {count} солдата с тех пор, как это правило включили',
      'игрок {seat} потерял меньше {count} солдат с тех пор, как это правило включили',
    ),
    peopleKilledSinceOn: plural(
      'игрок {seat} убил меньше {count} человека с тех пор, как это правило включили',
      'игрок {seat} убил меньше {count} человек с тех пор, как это правило включили',
    ),
  },
  animalCount: {
    seat: plural(
      'у игрока {seat} меньше {count} животного вида {species}',
      'у игрока {seat} меньше {count} животных вида {species}',
    ),
    wild: plural(
      'на карте живёт меньше {count} дикого животного вида {species}',
      'на карте живёт меньше {count} диких животных вида {species}',
    ),
  },
  seatInArea: 'у игрока {seat} нет никого в области {area} (ни людей, ни машин)',
  groupInArea: {
    people: 'никого из группы {group} нет в области {area}',
    vehicles: 'ни одной машины из группы {group} нет в области {area}',
  },
  soldierCountInArea: plural(
    'у игрока {seat} в области {area} меньше {count} солдата (не считая героев)',
    'у игрока {seat} в области {area} меньше {count} солдат (не считая героев)',
  ),
  civilianCountInArea: plural(
    'у игрока {seat} в области {area} меньше {count} гражданского (не считая героев)',
    'у игрока {seat} в области {area} меньше {count} гражданских (не считая героев)',
  ),
  animalCountInArea: {
    seat: plural(
      'у игрока {seat} в области {area} меньше {count} животного вида {species}',
      'у игрока {seat} в области {area} меньше {count} животных вида {species}',
    ),
    wild: plural(
      'в области {area} живёт меньше {count} дикого животного вида {species}',
      'в области {area} живёт меньше {count} диких животных вида {species}',
    ),
  },
  seatBuildingRevealed: 'игрок {seat} ещё не обнаружил ни одного здания игрока {owner}',
  groupRevealed: {
    people: 'никто из группы {group} не стоит на местности, разведанной игроком {seat}',
    vehicles: 'ни одна машина из группы {group} не стоит на местности, разведанной игроком {seat}',
    buildings: 'ни одно здание из группы {group} не стоит на местности, разведанной игроком {seat}',
    animals: 'ни одно животное из группы {group} не стоит на местности, разведанной игроком {seat}',
  },
  peopleOnLand: 'никто из группы {people} не находится на одном участке суши с точкой {point}',
  vehicleCount: {
    join: plural(
      'у игрока {seat} меньше {count} машины типа {vehicleType}[, а учтённые машины попадают в группу {into}]',
      'у игрока {seat} меньше {count} машин типа {vehicleType}[, а учтённые машины попадают в группу {into}]',
    ),
    leave: plural(
      'у игрока {seat} меньше {count} машины типа {vehicleType}[, а учтённые машины покидают {into}]',
      'у игрока {seat} меньше {count} машин типа {vehicleType}[, а учтённые машины покидают {into}]',
    ),
  },
  vehicleCountInArea: plural(
    'у игрока {seat} в области {area} меньше {count} машины типа {vehicleType}',
    'у игрока {seat} в области {area} меньше {count} машин типа {vehicleType}',
  ),
  goodsAmountInVehiclesInArea:
    'машины типа {vehicleType} игрока {seat} в области {area} везут в сумме меньше {amount} × {good}',
  peopleAboard: 'не все из группы {people} находятся на борту машины из группы {vehicles}',
  buildingCount: {
    join: 'у игрока {seat} меньше {count} × {houseType} (не считая стройплощадок)[, а учтённые здания попадают в группу {into}]',
    leave:
      'у игрока {seat} меньше {count} × {houseType} (не считая стройплощадок)[, а учтённые здания покидают {into}]',
  },
  buildingCountInArea:
    'у игрока {seat} в области {area} меньше {count} × {houseType} (не считая стройплощадок)',
  tributePaid: 'дань {tribute} не уплачена',
  buttonPressed: 'игрок {seat} не нажимает кнопку {button}',
  questionAnswered: 'игрок {seat} не выбирает вариант {answer} решения {question}',
  goodsAmountInArea:
    'товара {good} в области {area} меньше {amount} (считая землю, а также запасы зданий игрока {seat})',
  goodsAmountInBuildingsInArea:
    'здания игрока {seat} в области {area} хранят в сумме меньше {amount} × {good}',
  goodsAmount: 'у игрока {seat} в запасах меньше {amount} × {good}',
  goodsAmountInGroup: {
    vehicles: 'машины из группы {group} везут в сумме меньше {amount} × {good}',
    buildings: 'здания из группы {group} хранят в сумме меньше {amount} × {good}',
  },
  tradedGoodsAmount: plural(
    'купцы игрока {seat} пока получили от игрока {from} меньше {amount} единицы товара',
    'купцы игрока {seat} пока получили от игрока {from} меньше {amount} единиц товара',
  ),
  chestInArea: 'в области {area} нет неоткрытого сундука',
  counterIs: {
    atLeast: 'значение счётчика {counter} меньше {value}',
    atMost: 'значение счётчика {counter} больше {value}',
    equal: 'значение счётчика {counter} не равно {value}',
  },
} as const satisfies EditorMessages['rules']['vocabulary']['negated'];
